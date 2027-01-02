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


## Adaptive lot sizing (development stage)

The EA now calculates position volume from stop distance and an adaptive risk percentage:

- Base risk: 0.25% of current equity per trade (provisional).
- Maximum adaptive risk: 0.35%.
- One recent losing exit: risk reduced to 75% of base.
- Two or three consecutive losing exit deals: risk reduced to at most 50% of base (with a 0.10% floor).
- Four consecutive losing exit deals: new entries paused until the next broker day; risk remains reduced to 25% of base for the first eligible session after the pause.
- A 2% drawdown from the tracked equity peak reduces risk to at most 50% of base.
- A 5% drawdown from that peak blocks new entries.
- Risk can increase to at most 0.35% only after at least ten recent closed exit deals, positive net results, recent profit factor at or above 1.50, no current loss streak, and less than 0.5% drawdown from the tracked peak.
- A winning streak alone never increases risk.

The peak-equity reference is stored as a terminal Global Variable for this account, EA magic number and symbol. The recent-results sample groups entry and exit deals by MT5 position ID and counts a position only after its recorded exit volume covers its entry volume. Partial exits therefore contribute to one completed-position result, with realised profit, swap, commission and fees aggregated across the position's deals. This aggregation still requires MetaEditor compilation and Strategy Tester validation before production. Adaptive sizing is a guardrail, not proof of a profitable strategy, and it cannot eliminate gap or slippage risk.


## Broker execution safeguards (development stage)

The order path now includes additional defensive checks:

- Confirms terminal, EA and account trading permissions before sending an order.
- Checks the broker's symbol trading mode against BUY/SELL direction.
- Aligns SL and TP to the symbol's trade tick size, rounding protective prices away from the entry.
- Checks the larger of the broker stop-level and freeze-level distances before submitting.
- Floors calculated volume to the broker volume step and checks minimum/maximum volume.
- Estimates required margin with `OrderCalcMargin` and retains a 10% free-margin reserve.
- Selects the symbol's supported filling mode and checks the trade-server return code rather than trusting the `CTrade` boolean alone.

These checks are defensive, not a guarantee of execution. Prices, margin, stop rules and available liquidity can change between calculation and server processing. A broker can still reject or partially execute an order. Validate on the exact Exness demo symbol and account in MetaEditor and Strategy Tester before any trading use.


## M5 setup with M1 entry timing

The first entry-timing layer keeps the existing M5 EMA pullback setup and M15 trend context, then waits for a fresh M1 momentum confirmation:

- A qualifying completed M5 setup arms a single directional opportunity.
- The EA waits for a completed M1 candle that begins after the M5 setup became active; the M1 candle closing at the M5 boundary is deliberately ignored.
- BUY confirmation requires a bullish M1 candle, a close above the previous M1 high and the M1 EMA, a close in the upper 30% of its range, and a minimum body-to-range ratio.
- SELL confirmation applies the mirrored conditions.
- The M1 close must remain within the configured ATR extension cap from its EMA, helping avoid entries after an already-extended move.
- The opportunity expires after a configurable number of completed M1 candles (maximum four, matching the available M1 candles inside an M5 setup window). It does not chase a stale M5 setup.
- All signal checks use closed candles. The forming M1 candle is never used to confirm an entry.

This is an initial rule-based timing filter, not a validated profitable scalping strategy. Strict breakout confirmation may reduce trade frequency; loosening thresholds should be based on multi-month backtests including spread, slippage and Exness-specific execution conditions. The EA still does not guarantee multiple trades per hour, and its current one-position limit remains in force.


## Separate M5 strategy modules

The EA now has three independently switchable M5 setup modules. All require the existing M15 directional trend context, and all pass through the same M1 confirmation, execution guards, adaptive risk sizing and broker-safety checks.

1. **EMA pullback:** existing trend/pullback continuation setup.
2. **RSI momentum:** M5 fast/slow EMA alignment, RSI strength and direction, a directional completed candle, and M15 trend agreement.
3. **Range breakout:** a completed M5 close beyond the prior completed-bar range over a configurable lookback, with an ATR buffer and M15 trend agreement.

The router deliberately rejects a bar when more than one enabled strategy fires. This conservative overlap filter avoids counting correlated setups as independent evidence while the strategies are being tested. Strategy switches and thresholds are inputs; they are not optimised or validated yet.

These are candidate modules, not proven profitable strategies. They must be tested separately and then in combination using realistic spread, slippage, commission, swap and broker-feed assumptions. A strategy firing more often is not automatically better.
