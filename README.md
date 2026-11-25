# HostelOS - Full-Stack Hostel Management System

**HostelOS** is a modular Hostel Management System built with a **Node.js + Express.js + PostgreSQL (`pg`)** backend and a vanilla **HTML5, CSS3, and JavaScript** frontend. It provides role-based authentication (`Admin` and `Student`), PostgreSQL transactional integrity, session-based security, and full operational modules.

---

## Technology Stack

- **Backend**: Node.js, Express.js, PostgreSQL, `pg` (node-postgres), `bcrypt`, `express-session`, `express-validator`, `dotenv`
- **Frontend**: Semantic HTML5, CSS3 design tokens (light/dark mode), vanilla JavaScript (`fetch()` API)

---

## Project Structure

```text
HostelOS/
├── frontend/
│   ├── index.html          # Admin Dashboard / Student Portal Overview
│   ├── login.html          # Admin & Student Sign-In Portal
│   ├── students.html       # Student Management & Account Provisioning (Admin)
│   ├── rooms.html          # Room & Bed Allocation Management (Admin)
│   ├── mess.html           # Weekly Menu & Meal Attendance (Admin / Student view)
│   ├── fees.html           # Invoices, Partial Payments & Receipts (Admin / Student view)
│   ├── visitors.html       # Visitor Gate Check-In / Check-Out (Admin)
│   ├── complaints.html     # Maintenance Tickets & Resolution History (Admin / Student)
│   ├── reports.html        # 8 Live Reports + CSV/JSON Export + Print (Admin)
│   ├── settings.html       # System Stats, JSON Backup/Restore & Demo Reset (Admin)
│   ├── css/                # Modular stylesheets
│   └── js/                 # API client (api.js), UI framework, and page controllers
├── backend/
│   ├── config/db.js        # PostgreSQL pool & transaction helper
│   ├── controllers/        # HTTP route handlers
│   ├── database/
│   │   ├── schema.sql      # 13 core normalized tables + user_sessions
│   │   ├── seed.sql        # Idempotent operational sample data
│   │   ├── seedAdmin.js    # Secure Admin seed from environment variables
│   │   └── setup.js        # Schema + sample data + initial Admin setup
│   ├── middleware/         # Auth/RBAC, CSRF protection, rate limiting, validation, errors
│   ├── routes/             # Express routers with express-validator rules
│   ├── services/           # Business logic & PostgreSQL transactions
│   ├── utils/              # PgSessionStore, AppError, activityLogger
│   ├── tests/api.test.js   # Automated backend, security & PostgreSQL integration tests
│   ├── app.js              # Express app factory
│   ├── server.js           # HTTP server entrypoint
│   ├── package.json
│   └── .env.example
├── tests/verify.js         # Frontend JS syntax & HTML asset link verification
└── package.json            # Root convenience scripts
```

---

## Setup & Installation (Windows / Cross-Platform)

### 1. Install Dependencies
```bash
cd backend
npm install
```

### 2. Configure Environment Variables
Copy `backend/.env.example` to `backend/.env` and fill in your PostgreSQL connection details, session secret, initial Admin credentials, and Gmail SMTP configuration:
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`
- `SESSION_SECRET` (at least 16–32 random characters)
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (at least 8 characters; never commit `.env`)
- **Gmail SMTP Settings (Required for Passwordless Student Signup & Login Email OTP)**:
  - `SMTP_HOST=smtp.gmail.com`
  - `SMTP_PORT=587`
  - `SMTP_USER=your-gmail-address`
  - `SMTP_PASS=your-gmail-app-password`
  - `SMTP_FROM=your-gmail-address`

#### Setting Up a Gmail App Password
1. Sign in to your Google Account at `myaccount.google.com` and open **Security**.
2. Enable **2-Step Verification** if it is not already enabled.
3. Under **2-Step Verification**, scroll down to **App passwords** and generate a new 16-character App Password (select Mail / Other).
4. Set `SMTP_USER` and `SMTP_FROM` to your Gmail address, and paste the 16-character App Password (without spaces) into `SMTP_PASS` inside `backend/.env`.

> **Note:** If SMTP variables are left unconfigured or set to placeholder values, OTP endpoints fail cleanly with HTTP `503` instead of pretending an email was sent.

### 3. Create PostgreSQL Database & Seed / Migrate Data
```bash
psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE hostelos;"
npm run db:setup
```
If upgrading an existing HostelOS database without resetting data:
```bash
cd backend
npm run db:migrate
```
To create only the initial Admin account (idempotent):
```bash
npm run seed:admin
```

### 4. Authentication Workflows
- **Administrator Login**: On `login.html`, select **Admin Login** and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- **Passwordless Student Sign Up**: Admin first adds the student (with Roll Number and Email) in `students.html`. The student selects **Student Sign Up** on `login.html`, enters their Roll Number and registered Email Address, receives a 6-digit Email OTP via Gmail SMTP (valid for 5 minutes), and verifies it to activate their portal account and sign in.
- **Passwordless Student Login**: Verified students select **Student Login**, enter their registered Email Address or Roll Number, and sign in with a 6-digit Email OTP. Admins can update student email addresses or enable/disable any student's portal access from `students.html` (**Account** button).

### 4. Start the Server
From the project root:
```bash
npm start
```
Or inside `backend/`:
```bash
npm start
```
Open `http://localhost:5000` in your browser. Unauthenticated requests redirect to `/login.html`.

---

## Verification & Testing

Run both frontend asset/syntax verification and full PostgreSQL + API + security integration tests:
```bash
npm run test:all
```
Or individually:
- `npm test` — Frontend JS syntax and HTML asset link checks (`tests/verify.js`)
- `npm run test:backend` — PostgreSQL, auth, RBAC, CSRF, transactions, session expiration, and API tests (`backend/tests/api.test.js`)
