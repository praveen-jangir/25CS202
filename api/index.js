const { handleApi } = require('../handler');

module.exports = async (req, res) => {
  try {
    await handleApi(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Server error' }));
    }
  }
};
