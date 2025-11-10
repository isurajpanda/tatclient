import express from 'express';
import cors from 'cors';
import fetch from 'node-fetch';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(cors({
    origin: '*', 
    credentials: true
}));

app.use(express.static(path.join(__dirname, '..', 'public')));



// --- CONFIGURATION ---
const CONFIG = {
    TARGET_DOMAIN: "https://ais.tat.ac.in",
    USER_AGENT: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    ALLOWED_ORIGIN: "*",
    MAX_RETRIES: 2,
    INITIAL_RETRY_DELAY_MS: 1000,
    PORT: 3000
};

// --- UTILITIES ---

function fetchWithTimeout(url, options, timeout = 5000) {
    return Promise.race([
        fetch(url, options),
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), timeout)
        )
    ]);
}

async function fetchWithPrimary(path, options) {
    const primaryUrl = `${CONFIG.TARGET_DOMAIN}${path}`;
    try {
        const primaryResponse = await fetchWithTimeout(primaryUrl, options, 5000);
        if (primaryResponse.ok || primaryResponse.status === 302) {
            return primaryResponse;
        } else {
            const errorBody = await primaryResponse.text();
            console.error(`Primary URL returned non-OK status: ${primaryResponse.status}. Body: ${errorBody}`);
            throw new Error(`Failed to fetch from primary URL with status: ${primaryResponse.status}`);
        }
    } catch (error) {
        console.error(`Failed to fetch from primary URL: ${primaryUrl}`, error);
        throw new Error(`Failed to fetch from primary URL: ${error.message}`);
    }
}

// --- HTML PARSING ---

function parseWelcomeName(html) {
    try {
        const match = html.match(/<span [^>]*>\s*Welcome\s*,\s* ([^<]+)\s*<\/span>/i);
        if (match && match[1]) {
            const name = match[1].trim();
            return name;
        }
        return null;
    } catch (e) { console.error("PARSE_WELCOME_NAME", "An exception occurred.", e); return null; }
}
function parseStudentInfoTable(html) {
    const details = { name: null, registrationNumber: null, branch: null, section: null, semester: null, discipline: null, classRollNumber: null, labGroup: null, currentYear: null, session: null };
    try {
        const tableMatch = html.match(/<td[^>]+colspan=["']4["'][^>]*>\s*Student Information\s*<\/td>\s*<\/tr>\s*([\s\S]*?)<\/table>/i);
        const tableContentHtml = (tableMatch && tableMatch[1]) || '';
        const patterns = { registrationNumber: /<td[^>]*>\s*Registration number\s*<\/td>\s*<td[^>]*>([^<]+)<\/td>/i, session: /<td[^>]*>\s*Session:\s*<\/td>\s*<td[^>]*>([^<]+)<\/td>/i, name: /<td[^>]*>\s*Name:\s*<\/td>\s*<td[^>]*>([^<]+)<\/td>/i, discipline: /<td[^>]*>\s*Discipline\/Course:\s*<\/td>\s*<td[^>]*>([^<]+)<\/td>/i, semester: /<td[^>]*>\s*Semester:\s*<\/td\s*><td[^>]*>([^<]+)<\/td>/i, classRollNumber: /<td[^>]*>\s*Class Roll Number:\s*<\/td>\s*<td[^>]*>([^<]+)<\/td>/i, branch: /<td[^>]*>\s*Branch:\s*<\/td\s*><td[^>]*>([^<]+)<\/td>/i, labGroup: /<td[^>]*>\s*Lab-Group:\s*<\/td\s*><td[^>]*>([^<]+)<\/td>/i, section: /<td[^>]*>\s*Section:\s*<\/td\s*><td[^>]*>([^<]+)<\/td>/i, currentYear: /<td[^>]*>\s*Current Year:\s*<\/td\s*><td[^>]*>([^<]+)<\/td>/i };
        for (const key in patterns) {
            const match = tableContentHtml.match(patterns[key]);
            details[key] = match && match[1] ? match[1].trim() : 'N/A';
        }
    } catch (e) { console.error("PARSE_STUDENT_INFO", "An exception occurred.", e); }
    return details;
}

function parseLatestSemesterValue(html) {
    try {
        const selectMatch = html.match(/<select[^>]+name=["']semsav["'][^>]*>([\s\S]*?)<\/select>/i);
        if (!selectMatch || !selectMatch[1]) { return null; }
        const optionRegex = /<option[^>]+value=["'](\d+)["'][^>]*>/gi;
        let values = [], match;
        while ((match = optionRegex.exec(selectMatch[1])) !== null) { values.push(parseInt(match[1], 10)); }
        const latestSem = values.length > 0 ? Math.max(...values).toString() : null;
        return latestSem;
    } catch (e) { console.error("PARSE_LATEST_SEMESTER", "An exception occurred.", e); return null; }
}

function parseAttendanceTable(html) {
    const attendance = [];
    try {
        const tableRegex = /<table[^>]+class=["'][^"']*CSSTableGenerator[^"']*["'][^>]*>([\s\S]*?)<\/table>/gi;
        let tableMatch, tableCount = 0, targetTableHtml = null;
        while ((tableMatch = tableRegex.exec(html)) !== null) { if (++tableCount === 2) { targetTableHtml = tableMatch[1]; break; } }
        if (!targetTableHtml) { return attendance; }
        const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
        let rowMatch, isFirstRow = true;
        while ((rowMatch = rowRegex.exec(targetTableHtml)) !== null) {
            if (isFirstRow) { isFirstRow = false; continue; }
            const columns = (rowMatch[1].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || []).map(cell => cell.replace(/<[^>]+>/g, '').replace(/ /g, ' ').trim());
            if (columns.length >= 6) {
                const [ , code, subject, totalStr, attendedStr, percentageStr ] = columns;
                const total = parseInt(totalStr, 10), attended = parseInt(attendedStr, 10), percentage = parseFloat(percentageStr);
                if (subject && !isNaN(total) && !isNaN(attended) && !isNaN(percentage)) { attendance.push({ code, subject, total, attended, percentage }); }
            }
        }
    } catch (e) { console.error("PARSE_ATTENDANCE", "An exception occurred.", e); }
    return attendance;
}

function parseSemesterFromProfile(html) {
    try {
        const match = html.match(/<th align="left">Semester:<\/th>\s*<td>([^<]+)<\/td>/i);
        if (match && match[1]) {
            return match[1].trim();
        }
        return null;
    } catch (e) { console.error("PARSE_SEMESTER_FROM_PROFILE", "An exception occurred.", e); return null; }
}


// --- API ROUTE HANDLERS ---
async function handleLogin(req, res) {
    const { username, password } = req.body;

    if (!username || !password || !/^(1[5-9]|2[0-9]|30)\d{8,13}$/.test(username)) {
        return res.status(400).json({ success: false, message: 'Valid username (10-15 digits, starting with 15-30) and password required.' });
    }

    const browserCookieHeader = req.headers.cookie || '';
    const loginFormData = new URLSearchParams({ username, password });

    const loginResponse = await fetchWithPrimary('/ais/nextsislogin.jsp', {
        method: 'POST',
        body: loginFormData,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': CONFIG.USER_AGENT,
            'Referer': `${CONFIG.TARGET_DOMAIN}/ais/`,
            'Cookie': browserCookieHeader
        },
        redirect: 'manual'
    });

    if (loginResponse.status !== 302) {
        const bodyText = await loginResponse.text();
        const errorMsg = bodyText.includes('Invalid') ? 'Invalid username or password.' : 'Login failed. The portal may be down or your IP is blocked.';
        return res.status(401).json({ success: false, message: errorMsg });
    }

    let newSetCookieHeader = loginResponse.headers.get('set-cookie') || '';
    if (Array.isArray(newSetCookieHeader)) {
        newSetCookieHeader = newSetCookieHeader.join('; ');
    }

    const jsessionPart = newSetCookieHeader.split(';').find(part => part.trim().startsWith('JSESSIONID='));
    const finalCookieString = jsessionPart ? `${browserCookieHeader}; ${jsessionPart.trim()}` : browserCookieHeader;

    const commonHeaders = { 'Cookie': finalCookieString, 'User-Agent': CONFIG.USER_AGENT };

    // Fetch profile page to get the semester
    const profilePageResponse = await fetchWithPrimary('/ais/viewprofile.jsp', { headers: { ...commonHeaders, 'Referer': `${CONFIG.TARGET_DOMAIN}/ais/nextsislogin.jsp` } });
    if (!profilePageResponse.ok) {
        return res.status(502).json({ success: false, message: 'Login succeeded, but failed to load profile page to get semester.' });
    }
    const profileHtml = await profilePageResponse.text();
    const latestSemester = parseSemesterFromProfile(profileHtml);

    if (!latestSemester) {
        return res.status(500).json({ success: false, message: 'Could not parse semester from profile page.' });
    }

    const initialPageResponse = await fetchWithPrimary('/ais/studportal/attendancedetails.jsp', { headers: { ...commonHeaders, 'Referer': `${CONFIG.TARGET_DOMAIN}/ais/nextsislogin.jsp` } });

    if (!initialPageResponse.ok) {
        return res.status(502).json({ success: false, message: 'Login succeeded, but failed to load user data page.' });
    }
    
    const initialAttendanceHtml = await initialPageResponse.text();

    const [studentDetails, userNameFromPage] = await Promise.all([
        parseStudentInfoTable(initialAttendanceHtml),
        parseWelcomeName(initialAttendanceHtml)
    ]);

    if (!studentDetails.name) {
        return res.status(500).json({ success: false, message: 'Could not parse essential student data from the page.' });
    }
    
    const semesterSelectData = new URLSearchParams({ semsav: latestSemester, regdnum: username });
    const finalPageResponse = await fetchWithPrimary('/ais/studportal/attendancedetails.jsp', { method: 'POST', body: semesterSelectData, headers: { ...commonHeaders, 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': `${CONFIG.TARGET_DOMAIN}/ais/studportal/attendancedetails.jsp` } });

    if (!finalPageResponse.ok) {
        return res.status(502).json({ success: false, message: 'Failed to retrieve attendance for the latest semester.' });
    }
    
    const finalAttendanceHtml = await finalPageResponse.text();
    const attendanceData = parseAttendanceTable(finalAttendanceHtml);

    const userName = userNameFromPage || studentDetails.name;
    console.log(`${userName} /login`);

    res.status(200).json({
        success: true,
        userName: userName,
        studentDetails,
        attendance: attendanceData,
    });
}

async function handleProfile(req, res) {
    const { username, password } = req.body;

    if (!username || !password || !/^(1[5-9]|2[0-9]|30)\d{8,13}$/.test(username)) {
        return res.status(400).json({ success: false, message: 'Valid username (10-15 digits, starting with 15-30) and password required.' });
    }

    const browserCookieHeader = req.headers.cookie || '';
    
    const loginFormData = new URLSearchParams({ username, password });

    const loginResponse = await fetchWithPrimary('/ais/nextsislogin.jsp', {
        method: 'POST',
        body: loginFormData,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': CONFIG.USER_AGENT,
            'Referer': `${CONFIG.TARGET_DOMAIN}/ais/`,
            'Cookie': browserCookieHeader
        },
        redirect: 'manual'
    });

    if (loginResponse.status !== 302) {
        const bodyText = await loginResponse.text();
        const errorMsg = bodyText.includes('Invalid') ? 'Invalid username or password.' : 'Login failed. The portal may be down or your IP is blocked.';
        return res.status(401).json({ success: false, message: errorMsg });
    }

    let newSetCookieHeader = loginResponse.headers.get('set-cookie') || '';
    if (Array.isArray(newSetCookieHeader)) {
        newSetCookieHeader = newSetCookieHeader.join('; ');
    }

    const jsessionPart = newSetCookieHeader.split(';').find(part => part.trim().startsWith('JSESSIONID='));
    const finalCookieString = jsessionPart ? `${browserCookieHeader}; ${jsessionPart.trim()}` : browserCookieHeader;

    const commonHeaders = { 'Cookie': finalCookieString, 'User-Agent': CONFIG.USER_AGENT };
    const profilePageResponse = await fetchWithPrimary('/ais/viewprofile.jsp', { headers: { ...commonHeaders, 'Referer': `${CONFIG.TARGET_DOMAIN}/ais/nextsislogin.jsp` } });

    if (!profilePageResponse.ok) {
        return res.status(502).json({ success: false, message: 'Login succeeded, but failed to load user profile page.' });
    }
    
    const profileHtml = await profilePageResponse.text();

    const extractData = (regex, targetHtml = profileHtml) => {
        const match = targetHtml.match(regex);
        if (match && match[1]) {
            return match[1].replace(/\n/g, '').replace(/\s{2,}/g, ' ').trim();
        }
        return null;
    };

    // Regex to capture the content of the different information tables
    const collegeInfoRegex = /<td colspan="2" class="table_heading">\s*<img src="images\/fi.png">College Information\s*<\/td>\s*<\/tr>([\s\S]*?)<\/table>/;
    const studentInfoRegex = /<td colspan="2" class="table_heading">\s*<img src="images\/pi.png">Student\/Parents Personal Information\s*<\/td>\s*<\/tr>([\s\S]*?)<\/table>/;
    const parentInfoRegex = /<td colspan="2" class="table_heading">\s*<img src="images\/pi.png">Parents Personal Information\s*<\/td>\s*<\/tr>([\s\S]*?)<\/table>/;

    const collegeInfoHtml = profileHtml.match(collegeInfoRegex) ? profileHtml.match(collegeInfoRegex)[1] : '';
    const studentInfoHtml = profileHtml.match(studentInfoRegex) ? profileHtml.match(studentInfoRegex)[1] : '';
    const parentInfoHtml = profileHtml.match(parentInfoRegex) ? profileHtml.match(parentInfoRegex)[1] : '';

    const studentData = {
        name: extractData(/<td class="staff_name"[^>]*>([^<]+)<\/td>/),
        imageUrl: extractData(/<img src="(\/ais\/Staff\/[^ vital]+)"\/>/),
        collegeInfo: {
            branch: extractData(/<th align="left">Branch:<\/th>\s*<td>([^<]+)<\/td>/, collegeInfoHtml),
            discipline: extractData(/<th align="left">Discipline:<\/th>\s*<td>([^<]+)<\/td>/, collegeInfoHtml),
            currentYear: extractData(/<th align="left">Current Year:<\/th>\s*<td>([^<]+)<\/td>/, collegeInfoHtml),
            semester: extractData(/<th align="left">Semester:<\/th>\s*<td>([^<]+)<\/td>/, collegeInfoHtml),
            section: extractData(/<th align="left">Section:<\/th>\s*<td>([^<]+)<\/td>/, collegeInfoHtml),
            classRollNo: extractData(/<th align="left">Class Roll No:<\/th>\s*<td>([^<]+)<\/td>/, collegeInfoHtml),
            labGroup: extractData(/<th align="left">Lab Group:<\/th>\s*<td>([^<]+)<\/td>/, collegeInfoHtml)
        },
        personalInfo: {
            presentAddress: extractData(/<th align="left" valign="top">Present Address:<\/th>\s*<td[^>]*>([^<]+)<\/td>/, studentInfoHtml),
            phone: extractData(/<th align="left" valign="top">Phone:<\/th>[^<]*<td[^>]*>([^<]+)<\/td>/, studentInfoHtml),
            email: (() => {
                const emailTdContent = extractData(/<th align="left" valign="top">E-mail:<\/th>[^<]*<td[^>]*>(.*?)<\/td>/, studentInfoHtml);
                if (emailTdContent) {
                    const cfemailMatch = emailTdContent.match(/data-cfemail="([^"]+)"/);
                    if (cfemailMatch && cfemailMatch[1]) {
                        const encodedString = cfemailMatch[1];
                        let email = '';
                        let r = parseInt(encodedString.substr(0, 2), 16);
                        for (let n = 2; encodedString.length - n; n += 2) {
                            email += String.fromCharCode(parseInt(encodedString.substr(n, 2), 16) ^ r);
                        }
                        return email;
                    }
                    // If no data-cfemail, return the raw content (might be plain email or other text)
                    return emailTdContent.trim();
                }
                return null; // If the email <td> itself is not found
            })(),
            dob: extractData(/<th align="left" valign="top">DOB:<\/th>[^<]*<td[^>]*>([^<]+)<\/td>/, studentInfoHtml)
        },
        parentInfo: {
            mothersName: extractData(/<td[^>]*>Mother's Name:<\/td>\s*<td[^>]*>([^<]+)<\/td>/, parentInfoHtml),
            fathersName: extractData(/<td[^>]*>Father's Name:<\/td>\s*<td[^>]*>([^<]+)<\/td>/, parentInfoHtml),
            localGuardian: extractData(/<td valign="top">Local Guardian:<\/td>\s*<td[^>]*>([^<]+)<\/td>/, parentInfoHtml),
            permanentAddress: extractData(/<td valign="top">Permanent Address:<\/td>\s*<td[^>]*>([^<]+)<\/td>/, parentInfoHtml),
            phone: extractData(/<td>Phone:<\/td>\s*<td[^>]*>([^<]+)<\/td>/, parentInfoHtml),
            email: (() => {
                const emailTdContent = extractData(/<td>E-mail:<\/td>\s*<td[^>]*>(.*?)<\/td>/, parentInfoHtml);
                if (emailTdContent) {
                    const cfemailMatch = emailTdContent.match(/data-cfemail="([^"]+)"/);
                    if (cfemailMatch && cfemailMatch[1]) {
                        const encodedString = cfemailMatch[1];
                        let email = '';
                        let r = parseInt(encodedString.substr(0, 2), 16);
                        for (let n = 2; encodedString.length - n; n += 2) {
                            email += String.fromCharCode(parseInt(encodedString.substr(n, 2), 16) ^ r);
                        }
                        return email;
                    }
                    return emailTdContent.trim();
                }
                return null;
            })()
        }
    };

    // Clean up the extracted data
    if (studentData.personalInfo.phone) {
        studentData.personalInfo.phone = studentData.personalInfo.phone.replace(/\s/g, '');
    }
    if (studentData.parentInfo.phone) {
        studentData.parentInfo.phone = studentData.parentInfo.phone.replace(/\s/g, '');
    }
    if (studentData.parentInfo.permanentAddress) {
        studentData.parentInfo.permanentAddress = studentData.parentInfo.permanentAddress.replace(/\s\s+/g, ' ');
    }

    console.log(`${studentData.name} /profile`);

    res.status(200).json({
        success: true,
        ...studentData
    });
}

// --- EXPRESS ROUTES ---
app.post('/login', async (req, res) => {
    try {
        await handleLogin(req, res);
    } catch (error) {
        console.error(`Error handling login request: ${error}`);
        res.status(500).json({ success: false, message: 'An unexpected server error occurred.' });
    }
});

app.post('/profile', async (req, res) => {
    try {
        await handleProfile(req, res);
    } catch (error) {
        console.error(`Error handling profile request: ${error}`);
        res.status(500).json({ success: false, message: 'An unexpected server error occurred.' });
    }
});

// Handle 404
app.use((req, res, next) => {
    res.status(404).json({ success: false, message: "API endpoint not found." });
});


// Start the server
console.log('Registered routes:');
app._router.stack.forEach(function(r){
  if (r.route && r.route.path){
    console.log(r.route.path);
  }
});
app.listen(CONFIG.PORT, () => {
    console.log(`Server is running on http://localhost:${CONFIG.PORT}`);
});