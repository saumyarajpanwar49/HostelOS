const path = require('path');
const express = require('express');
const session = require('express-session');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { pool, testConnection } = require('./config/db');
const PgSessionStore = require('./utils/sessionStore');
const { csrfProtection } = require('./middleware/csrf');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const studentRoutes = require('./routes/studentRoutes');
const roomRoutes = require('./routes/roomRoutes');
const messRoutes = require('./routes/messRoutes');
const feeRoutes = require('./routes/feeRoutes');
const visitorRoutes = require('./routes/visitorRoutes');
const complaintRoutes = require('./routes/complaintRoutes');
const reportRoutes = require('./routes/reportRoutes');
const settingsRoutes = require('./routes/settingsRoutes');

function createApp(options = {}) {
  const app = express();
  const frontendDir = path.resolve(__dirname, '../frontend');

  const sessionSecret = options.sessionSecret || process.env.SESSION_SECRET;
  if (!sessionSecret || sessionSecret.length < 16) {
    throw new Error('SESSION_SECRET must be set in .env and be at least 16 characters long.');
  }

  const sessionMaxAgeMs = parseInt(options.sessionMaxAgeMs || process.env.SESSION_MAX_AGE_MS, 10) || 3600000;

  if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  // Basic security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-XSS-Protection', '0');
    next();
  });

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use(
    session({
      name: 'hostelos.sid',
      secret: sessionSecret,
      store: new PgSessionStore({ pool, ttlMs: sessionMaxAgeMs }),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.COOKIE_SECURE === 'true',
        maxAge: sessionMaxAgeMs
      }
    })
  );

  // Health check
  app.get('/api/health', async (_req, res, next) => {
    try {
      const dbInfo = await testConnection();
      res.json({
        success: true,
        status: 'ok',
        database: dbInfo.database,
        timestamp: dbInfo.now
      });
    } catch (err) {
      next(err);
    }
  });

  // CSRF protection for all session-authenticated mutating API requests
  app.use('/api', csrfProtection);

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/mess', messRoutes);
  app.use('/api/fees', feeRoutes);
  app.use('/api/visitors', visitorRoutes);
  app.use('/api/complaints', complaintRoutes);
  app.use('/api', reportRoutes);
  app.use('/api/settings', settingsRoutes);

  // Server-side protection for HTML pages
  const adminOnlyPages = new Set([
    '/students.html',
    '/rooms.html',
    '/visitors.html',
    '/reports.html',
    '/settings.html'
  ]);

  const authenticatedPages = new Set([
    '/',
    '/index.html',
    '/mess.html',
    '/fees.html',
    '/complaints.html',
    ...adminOnlyPages
  ]);

  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    const reqPath = req.path;

    if (reqPath === '/login.html') {
      return next();
    }

    if (authenticatedPages.has(reqPath)) {
      if (!req.session || !req.session.user) {
        return res.redirect('/login.html');
      }
      if (adminOnlyPages.has(reqPath) && req.session.user.role !== 'Admin') {
        return res.status(403).send(`
          <!DOCTYPE html>
          <html lang="en">
          <head><meta charset="UTF-8"><title>Access Denied - HostelOS</title>
          <link rel="stylesheet" href="/css/variables.css"><link rel="stylesheet" href="/css/base.css"><link rel="stylesheet" href="/css/components.css"></head>
          <body style="display:flex;align-items:center;justify-content:center;min-height:100vh;background:var(--bg-app);padding:24px;">
            <div class="card" style="max-width:440px;padding:32px;text-align:center;">
              <h2 style="color:var(--color-danger);margin-bottom:8px;">403 — Access Denied</h2>
              <p style="color:var(--text-muted);margin-bottom:20px;">This administration module is restricted to Hostel Administrators.</p>
              <a href="/index.html" class="btn btn-primary">Return to Student Dashboard</a>
            </div>
          </body></html>
        `);
      }
    }

    return next();
  });

  // Serve static frontend files
  app.use(express.static(frontendDir));

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };

