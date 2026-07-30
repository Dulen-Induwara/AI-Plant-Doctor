require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// 🗄️ 1. Initialize Professional SQLite Database
const db = new Database('plant_doctor.db');
db.pragma('journal_mode = WAL'); // Performance optimization
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS diagnoses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    species TEXT,
    pathology TEXT,
    severity TEXT,
    status TEXT,
    clinical_notes TEXT,
    prescription TEXT,
    prophylaxis TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// 🛡️ 2. Authentication Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access denied. No token provided.' });

  try {
    const verified = jwt.verify(token, process.env.JWT_SECRET);
    req.user = verified; // Adds user ID to the request
    next();
  } catch (err) {
    res.status(403).json({ error: 'Invalid or expired token.' });
  }
}

// 🔐 3. Auth Routes
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, full_name } = req.body;
    if (!email || !password || !full_name) return res.status(400).json({ error: 'All fields are required.' });

    const existingUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (existingUser) return res.status(409).json({ error: 'Email already registered.' });

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const stmt = db.prepare('INSERT INTO users (email, password_hash, full_name) VALUES (?, ?, ?)');
    const info = stmt.run(email, passwordHash, full_name);

    const token = jwt.sign({ id: info.lastInsertRowid, email }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: info.lastInsertRowid, email, full_name } });
  } catch (error) {
    res.status(500).json({ error: 'Registration failed.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) return res.status(401).json({ error: 'Invalid email or password.' });

    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) return res.status(401).json({ error: 'Invalid email or password.' });

    const token = jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, email: user.email, full_name: user.full_name } });
  } catch (error) {
    res.status(500).json({ error: 'Login failed.' });
  }
});

app.get('/api/auth/me', authenticateToken, (req, res) => {
  const user = db.prepare('SELECT id, email, full_name, created_at FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});

// 🌿 4. Diagnostic Routes (Protected)
app.post('/api/diagnose', authenticateToken, upload.single('specimen'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No specimen uploaded.' });

    const apiKey = process.env.GROQ_API_KEY;
    const base64 = req.file.buffer.toString('base64');
    const mimeType = req.file.mimetype;
    const url = 'https://api.groq.com/openai/v1/chat/completions';
    
    const payload = {
      model: "qwen/qwen3.6-27b",
      messages: [
        {
          role: "system",
          content: "You are an expert botanist. Analyze the image. You MUST respond with ONLY a valid JSON object. DO NOT output any <think> tags, chain of thought, reasoning, or conversational text. Your response MUST start with '{' and end with '}'. Schema: { \"status\": \"healthy\"|\"diseased\"|\"unclear\", \"species\": \"string\", \"pathology\": \"string\", \"severity\": \"Low\"|\"Medium\"|\"High\", \"clinical_notes\": \"string\", \"prescription\": [\"string\"], \"prophylaxis\": [\"string\"] }"
        },
        {
          role: "user",
          content: [
            { type: "text", text: "Diagnose this plant. Output ONLY the JSON object." },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } }
          ]
        }
      ],
      temperature: 0.1,
      max_tokens: 2000
    };

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!response.ok) throw new Error('AI API rejected the request.');

    const data = await response.json();
    let text = data.choices[0].message.content;
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("AI didn't return valid JSON.");
    
    const diagnosis = JSON.parse(jsonMatch[0]);

    // 💾 SAVE TO DATABASE
    const stmt = db.prepare(`
      INSERT INTO diagnoses (user_id, species, pathology, severity, status, clinical_notes, prescription, prophylaxis) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      req.user.id, 
      diagnosis.species, 
      diagnosis.pathology, 
      diagnosis.severity, 
      diagnosis.status, 
      diagnosis.clinical_notes,
      JSON.stringify(diagnosis.prescription || []),
      JSON.stringify(diagnosis.prophylaxis || [])
    );

    res.json(diagnosis);

  } catch (error) {
    console.error("🔥 SERVER ERROR:", error.message);
    res.status(500).json({ error: error.message });
  }
});

// 📊 5. Get User's Diagnostic History
app.get('/api/diagnoses', authenticateToken, (req, res) => {
  const history = db.prepare(`
    SELECT id, species, pathology, severity, status, created_at 
    FROM diagnoses WHERE user_id = ? ORDER BY created_at DESC
  `).all(req.user.id);
  
  // Parse JSON strings back to arrays for the frontend
  const formatted = history.map(h => ({
    ...h,
    created_at: new Date(h.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }));
  
  res.json(formatted);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🌿 AI Plant Doctor (Pro Edition) running on http://localhost:${PORT}`));