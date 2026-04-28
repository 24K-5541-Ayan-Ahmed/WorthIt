const express  = require('express');
const router   = express.Router();
const userCtrl = require('../controllers/user');

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password required.' });
    const user = await userCtrl.verifyLocalUser(email, password);
    if (!user) return res.status(401).json({ error: 'Invalid email or password.' });
    req.session.user = { user_id: user.user_id, username: user.username, avatar_url: user.avatar_url, theme: user.theme };
    res.json({ ok: true, user: req.session.user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;
    if (!username || !email || !password)
      return res.status(400).json({ error: 'Username, email, and password are required.' });
    if (username.length < 2 || username.length > 100)
      return res.status(400).json({ error: 'Username must be 2–100 characters.' });
    if (password.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    const { user, error } = await userCtrl.registerLocalUser(username, email, password);
    if (error) return res.status(409).json({ error });
    req.session.user = { user_id: user.user_id, username: user.username, avatar_url: user.avatar_url, theme: user.theme };
    res.json({ ok: true, user: req.session.user });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

router.get('/discord', (req, res) => {
  const clientId    = process.env.DISCORD_CLIENT_ID;
  const redirectUri = encodeURIComponent(process.env.DISCORD_REDIRECT_URI || 'http://localhost:3000/auth/discord/callback');
  const scope       = encodeURIComponent('identify email');
  if (!clientId) return res.redirect('/?error=discord_not_configured');
  res.redirect(`https://discord.com/api/oauth2/authorize?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=${scope}`);
});

router.get('/discord/callback', async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) return res.redirect('/?error=no_code');
    const redirectUri = process.env.DISCORD_REDIRECT_URI || 'http://localhost:3000/auth/discord/callback';
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id:     process.env.DISCORD_CLIENT_ID,
        client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type:    'authorization_code',
        code,
        redirect_uri:  redirectUri,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) return res.redirect('/?error=discord_token');
    const discordUserRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const du = await discordUserRes.json();
    const avatar_url = du.avatar ? `https://cdn.discordapp.com/avatars/${du.id}/${du.avatar}.png` : null;
    if (req.session.user) {
      await userCtrl.connectDiscord(req.session.user.user_id, du.id, avatar_url);
      req.session.user.avatar_url = avatar_url;
      return res.redirect('/?connected=discord');
    }
    const user = await userCtrl.upsertDiscordUser({ discord_id: du.id, username: du.username, email: du.email || null, avatar_url });
    req.session.user = { user_id: user.user_id, username: user.username, avatar_url: user.avatar_url, theme: user.theme };
    res.redirect('/');
  } catch (err) {
    console.error('Discord callback error:', err);
    res.redirect('/?error=discord_failed');
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

router.get('/me', (req, res) => {
  if (!req.session.user) return res.json({ user: null });
  res.json({ user: req.session.user });
});

module.exports = router;
