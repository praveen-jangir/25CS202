# CodeClass

## Run
1. Install Node.js 18 or newer (nodejs.org).
2. In this folder run: `node server.js` (no npm install needed).
3. Open http://localhost:3000

The terminal prints the teacher password (user `admin`). It changes on every start unless you set your own:
- Windows (PowerShell): `$env:ADMIN_PASSWORD="yourpassword"; node server.js`
- Mac/Linux: `ADMIN_PASSWORD=yourpassword node server.js`

Students on the same Wi-Fi open http://YOUR-COMPUTER-IP:3000

## Scoring
Each check is `file | required text | points`, for example `js | addEventListener | 20`.
The score is the percentage of points passed; the best score counts.
Checks look for text and do not test behaviour, so review submissions. A score you change is locked.

## Data
Everything is saved in data.json. Back it up. For public internet use, add HTTPS and login rate limits first.
