require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path    = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Sessions are stored in memory by default. For production, swap to
// connect-pg-simple using the session table defined in schema.sql.
app.use(session({
  secret:            process.env.SESSION_SECRET || 'worthit_dev_secret_change_me',
  resave:            false,
  saveUninitialized: false,
  cookie: { secure: false, httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 }, // 7 days
}));

app.use(express.static(path.join(__dirname, 'public')));

app.use('/auth', require('./src/routes/auth'));
app.use('/api',  require('./src/routes/api'));

// Catch-all so the frontend can handle any unmatched path.
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => console.log(`WorthIt running → http://localhost:${PORT}`));
