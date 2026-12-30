module.exports = (req, res) => {
  res.status(200).json({
    success: true,
    system: "AI SMART TRADER",
    status: "ONLINE",
    version: "1.0"
  });
};
