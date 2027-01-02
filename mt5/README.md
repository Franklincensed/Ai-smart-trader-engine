# AI SMART TRADER MT5 EA

## Initial foundation

`Experts/AISmartTraderGoldScalper.mq5` is the first MT5 Expert Advisor foundation.

- Restricted to chart symbols beginning with `XAUUSD` (broker suffixes are allowed).
- Demo account required by default.
- Order execution is OFF by default and must be enabled manually.
- Live trading is separately disabled by default.
- Scans on ticks and a short timer, but evaluates each completed M5 candle only once.
- First provisional strategy: M5 EMA trend/pullback with M15 EMA trend context.
- Includes spread, position-count, risk-sizing and daily-loss guards.
- Uses closed candles for signal decisions to avoid acting on a still-forming candle.

## Important limitations

This is a development foundation, not a production-ready or profitable trading system. The EMA rules, ATR stop multiplier, reward/risk and spread limit are provisional. They must be validated against the historical tests and the actual Exness account's symbol specifications, spread, commissions, swaps, execution and slippage.

The current EA does not yet include the breakout and momentum modules, Telegram command integration, persistent pause/resume state, or a complete trade-management/dashboard layer. Those are separate development stages.

Do not enable live trading. Compile in MetaEditor, resolve compiler diagnostics, then run Strategy Tester and an Exness demo account before any live consideration.
