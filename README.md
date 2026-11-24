# Trident Attendance Client


## System overview

```mermaid
flowchart LR
  A[Browser interface] --> B[Express API]
  B --> C[Academic portal]
  C --> B
  B --> A
```

This is an unofficial student project. Use only with authorized accounts; do not publish real student records or credentials.


## Description

This is a full-stack application designed to provide a faster, graphical, and more user-friendly way to view student attendance and profile information from the Trident Academy of Technology's Academic information system (AIS).

The backend is a Node.js/Express server that acts as a proxy to the official AIS portal, handling login and data scraping. The frontend is a modern, single-page web interface that presents the attendance data in an intuitive and graphical format.

## Technology Stack

### Backend
- **[Node.js](https://nodejs.org/)**: JavaScript runtime environment.
- **[Express.js](https://expressjs.com/)**: Web application framework for creating the API.
- **[node-fetch](https://www.npmjs.com/package/node-fetch)**: Used to make HTTP requests to the AIS portal.
- **[CORS](https://www.npmjs.com/package/cors)**: Middleware to enable Cross-Origin Resource Sharing.

### Frontend
- **HTML5 & CSS3**: For the structure and styling of the application.
- **Vanilla JavaScript**: For all frontend logic and interactivity.
- **[jsPDF](https://github.com/parallax/jsPDF)** & **[jsPDF-AutoTable](https://github.com/simonbengtsson/jsPDF-AutoTable)**: For generating and exporting attendance reports as PDF files.

## Features

### Backend
- **API Proxy**: Securely proxies requests to the AIS portal.
- **Authentication**: Handles user login and manages session cookies.
- **HTML Scraping**: Efficiently parses the raw HTML from the AIS portal to extract structured data.
- **Static File Serving**: Serves the frontend application.
- **Defined API**: Offers `/login` and `/profile` endpoints for easy data access.

### Frontend
- **Graphical Attendance View**: Displays subject-wise attendance with animated circular progress bars for a quick visual summary.
- **Attendance Calculator**: Shows how many classes you can miss or need to attend to maintain 75% attendance for each subject.
- **Fast & Responsive UI**: A modern, single-page application experience that works smoothly on both desktop and mobile devices.
- **Export to PDF**: Generate a clean, formatted PDF of your complete attendance report with a single click.
- **Data Caching**: Caches your attendance data in the browser to provide instant access and reduce unnecessary logins.
- **Animated Interface**: Features a dynamic, animated background and smooth UI transitions for a polished user experience.
- **Real-time Feedback**: Provides clear loading and error states during data fetching.

## Prerequisites

Before you begin, ensure you have the following installed:
- [Node.js](https://nodejs.org/en/) (which includes npm)

## Installation

1. Clone the repository or download the source code.
2. Open a terminal in the project's root directory.
3. Install the required dependencies:
   ```bash
   npm install
   ```

## Usage

To start the server, run the following command in the project's root directory:

```bash
npm start
```

The server will start on `http://localhost:3000`. You can open this URL in your web browser to use the application.

## API Endpoints

The server exposes the following API endpoints:

### `POST /login`

This endpoint fetches the user's attendance data.

**Request Body:**
```json
{
  "username": "YOUR_USERNAME",
  "password": "YOUR_PASSWORD"
}
```

**Success Response (200):**
```json
{
  "success": true,
  "userName": "Your Name",
  "studentDetails": { ... },
  "attendance": [ ... ]
}
```

### `POST /profile`

This endpoint fetches the user's detailed profile information.

**Request Body:**
```json
{
  "username": "YOUR_USERNAME",
  "password": "YOUR_PASSWORD"
}
```

**Success Response (200):**
```json
{
  "success": true,
  "name": "Your Name",
  "imageUrl": "...",
  "collegeInfo": { ... },
  "personalInfo": { ... },
  "parentInfo": { ... }
}
```
