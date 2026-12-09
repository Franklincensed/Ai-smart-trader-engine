const {
  getBiquoteMarketData
} = require("../lib/biquote-market-data");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const symbol = req.query.symbol || "XAU/USD";
  const interval = req.query.interval || "1min";

  const result = await getBiquoteMarketData(
    symbol,
    interval
  );

  return res.status(result.status).json(result.body);
};
