//+------------------------------------------------------------------+
//| AI SMART TRADER - Gold Continuous Scalper                         |
//| Initial EA foundation: demo-first, XAUUSD-only, closed-bar logic  |
//+------------------------------------------------------------------+
#property strict
#property version   "0.10"
#property description "AI SMART TRADER Gold-only continuous scalper foundation"

#include <Trade/Trade.mqh>

CTrade trade;

// ---- Safety and execution controls --------------------------------
input bool   InpEnableExecution       = false;  // Must be enabled manually in MT5
input bool   InpAllowLiveTrading      = false;  // Separate live-account permission
input bool   InpRequireDemoAccount    = true;
input string InpGoldSymbolPrefix      = "XAUUSD"; // Allows broker suffixes, rejects other symbols
input ulong  InpMagicNumber           = 27010201;
input int    InpMaxPositions          = 1;
input int    InpMaxSpreadPoints       = 80;
input double InpRiskPercent           = 0.25;   // Base risk per trade; provisional
input bool   InpAdaptiveRisk          = true;   // Reduce risk after losses/drawdown
input double InpMaxRiskPercent        = 0.35;   // Hard cap for any adaptive increase
input double InpRiskIncreaseFactor    = 1.25;   // Increase only after strong recent results
input double InpRecentProfitFactorMin = 1.50;   // Minimum PF over recent closed exit deals
input double InpDrawdownReducePercent = 2.0;    // Reduce risk from tracked equity peak
input double InpDrawdownHaltPercent   = 5.0;    // Block entries at this peak drawdown
input double InpDailyLossLimitPercent = 2.0;    // Blocks new entries after this daily loss

// ---- Provisional first strategy parameters ------------------------
input ENUM_TIMEFRAMES InpEntryTimeframe = PERIOD_M5;
input ENUM_TIMEFRAMES InpTrendTimeframe = PERIOD_M15;
input int    InpFastEMA                = 9;
input int    InpPullbackEMA            = 21;
input int    InpTrendEMA               = 50;
input int    InpATRPeriod              = 14;
input double InpATRStopMultiplier      = 1.5;
input double InpRewardRisk             = 1.5;
input int    InpScanSeconds            = 2;

int fastEmaHandle = INVALID_HANDLE;
int pullbackEmaHandle = INVALID_HANDLE;
int trendEmaHandle = INVALID_HANDLE;
int atrHandle = INVALID_HANDLE;
datetime lastProcessedEntryBar = 0;
double trackedEquityPeak = 0.0;
string equityPeakKey = "";

enum ENUM_SCALP_SIGNAL
{
   SCALP_NONE = 0,
   SCALP_BUY  = 1,
   SCALP_SELL = -1
};

//+------------------------------------------------------------------+
int OnInit()
{
   if(StringFind(_Symbol, InpGoldSymbolPrefix) != 0)
   {
      Print("AI SMART TRADER: rejected chart symbol ", _Symbol,
            ". This EA is restricted to ", InpGoldSymbolPrefix, " symbols.");
      return INIT_FAILED;
   }

   if(InpRequireDemoAccount &&
      AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO)
   {
      Print("AI SMART TRADER: demo account required. Execution is disabled.");
      return INIT_FAILED;
   }

   if(AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL &&
      !InpAllowLiveTrading)
   {
      Print("AI SMART TRADER: live trading permission is OFF.");
      // Scanner may initialise, but execution remains blocked below.
   }

   if(InpRiskPercent <= 0.0 || InpRiskPercent > 0.5 ||
      InpMaxRiskPercent < InpRiskPercent || InpMaxRiskPercent > 0.5 ||
      InpRiskIncreaseFactor < 1.0 || InpRiskIncreaseFactor > 1.5 ||
      InpRecentProfitFactorMin < 1.0 ||
      InpDrawdownReducePercent <= 0.0 ||
      InpDrawdownHaltPercent <= InpDrawdownReducePercent ||
      InpDailyLossLimitPercent <= 0.0 || InpDailyLossLimitPercent > 10.0 ||
      InpMaxPositions < 1 || InpMaxSpreadPoints < 1 ||
      InpATRStopMultiplier <= 0.0 || InpRewardRisk <= 0.0)
   {
      Print("AI SMART TRADER: invalid risk or execution inputs.");
      return INIT_PARAMETERS_INCORRECT;
   }

   fastEmaHandle = iMA(_Symbol, InpEntryTimeframe, InpFastEMA, 0, MODE_EMA, PRICE_CLOSE);
   pullbackEmaHandle = iMA(_Symbol, InpEntryTimeframe, InpPullbackEMA, 0, MODE_EMA, PRICE_CLOSE);
   trendEmaHandle = iMA(_Symbol, InpTrendTimeframe, InpTrendEMA, 0, MODE_EMA, PRICE_CLOSE);
   atrHandle = iATR(_Symbol, InpEntryTimeframe, InpATRPeriod);

   if(fastEmaHandle == INVALID_HANDLE || pullbackEmaHandle == INVALID_HANDLE ||
      trendEmaHandle == INVALID_HANDLE || atrHandle == INVALID_HANDLE)
   {
      Print("AI SMART TRADER: failed to create indicator handles.");
      return INIT_FAILED;
   }

   trade.SetExpertMagicNumber(InpMagicNumber);
   trade.SetDeviationInPoints(20);
   equityPeakKey = "AST_PEAK_" + IntegerToString((int)AccountInfoInteger(ACCOUNT_LOGIN)) +
                   "_" + IntegerToString((int)InpMagicNumber) + "_" + _Symbol;
   trackedEquityPeak = AccountInfoDouble(ACCOUNT_EQUITY);
   if(GlobalVariableCheck(equityPeakKey))
      trackedEquityPeak = MathMax(trackedEquityPeak, GlobalVariableGet(equityPeakKey));
   GlobalVariableSet(equityPeakKey, trackedEquityPeak);
   EventSetTimer(MathMax(1, InpScanSeconds));

   Print("AI SMART TRADER Gold Scalper initialised on ", _Symbol,
         ". Execution=", (InpEnableExecution ? "ON" : "OFF"),
         ". Strategy parameters are provisional.");
   return INIT_SUCCEEDED;
}

//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   EventKillTimer();
   if(fastEmaHandle != INVALID_HANDLE) IndicatorRelease(fastEmaHandle);
   if(pullbackEmaHandle != INVALID_HANDLE) IndicatorRelease(pullbackEmaHandle);
   if(trendEmaHandle != INVALID_HANDLE) IndicatorRelease(trendEmaHandle);
   if(atrHandle != INVALID_HANDLE) IndicatorRelease(atrHandle);
}

void OnTick()  { ScanForOpportunity(); }
void OnTimer() { ScanForOpportunity(); }

// Keep the equity high-water mark current even while a position is open
// and no fresh entry signal is being evaluated.
void UpdateTrackedEquityPeak()
{
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   if(equity <= 0.0 || equityPeakKey == "")
      return;

   if(trackedEquityPeak <= 0.0 || equity > trackedEquityPeak)
   {
      trackedEquityPeak = equity;
      GlobalVariableSet(equityPeakKey, trackedEquityPeak);
   }
}

//+------------------------------------------------------------------+
void ScanForOpportunity()
{
   UpdateTrackedEquityPeak();

   if(StringFind(_Symbol, InpGoldSymbolPrefix) != 0)
      return;

   datetime entryBar = iTime(_Symbol, InpEntryTimeframe, 0);
   if(entryBar <= 0 || entryBar == lastProcessedEntryBar)
      return;

   // Evaluate each completed entry-timeframe candle only once.
   lastProcessedEntryBar = entryBar;

   ENUM_SCALP_SIGNAL signal = GetTrendPullbackSignal();
   if(signal == SCALP_NONE)
      return;

   string direction = (signal == SCALP_BUY ? "BUY" : "SELL");
   Print("AI SMART TRADER candidate: ", direction, " ", _Symbol,
         " on ", EnumToString(InpEntryTimeframe));

   if(!ExecutionPermissionGranted())
      return;

   if(!MarketGuardsPass())
      return;

   if(CountOurPositions() >= InpMaxPositions)
      return;

   OpenRiskManagedPosition(signal);
}

//+------------------------------------------------------------------+
//| First provisional strategy: M5 EMA trend + pullback continuation  |
//+------------------------------------------------------------------+
ENUM_SCALP_SIGNAL GetTrendPullbackSignal()
{
   MqlRates entryRates[];
   MqlRates trendRates[];
   double fast[];
   double pullback[];
   double trend[];
   double atr[];

   ArraySetAsSeries(entryRates, true);
   ArraySetAsSeries(trendRates, true);
   ArraySetAsSeries(fast, true);
   ArraySetAsSeries(pullback, true);
   ArraySetAsSeries(trend, true);
   ArraySetAsSeries(atr, true);

   if(CopyRates(_Symbol, InpEntryTimeframe, 0, 3, entryRates) < 3 ||
      CopyRates(_Symbol, InpTrendTimeframe, 0, 3, trendRates) < 3 ||
      CopyBuffer(fastEmaHandle, 0, 0, 3, fast) < 3 ||
      CopyBuffer(pullbackEmaHandle, 0, 0, 3, pullback) < 3 ||
      CopyBuffer(trendEmaHandle, 0, 0, 3, trend) < 3 ||
      CopyBuffer(atrHandle, 0, 0, 3, atr) < 3)
      return SCALP_NONE;

   // Use only closed candles (index 1 and 2), never the forming candle.
   bool bullishTrend = trendRates[1].close > trend[1];
   bool bearishTrend = trendRates[1].close < trend[1];

   bool bullishPullback =
      fast[1] > pullback[1] &&
      entryRates[2].low <= fast[2] &&
      entryRates[1].close > fast[1] &&
      entryRates[1].close > entryRates[1].open;

   bool bearishPullback =
      fast[1] < pullback[1] &&
      entryRates[2].high >= fast[2] &&
      entryRates[1].close < fast[1] &&
      entryRates[1].close < entryRates[1].open;

   if(bullishTrend && bullishPullback && atr[1] > 0.0)
      return SCALP_BUY;

   if(bearishTrend && bearishPullback && atr[1] > 0.0)
      return SCALP_SELL;

   return SCALP_NONE;
}

//+------------------------------------------------------------------+
bool ExecutionPermissionGranted()
{
   if(!InpEnableExecution)
      return false;

   long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   if(mode == ACCOUNT_TRADE_MODE_REAL && !InpAllowLiveTrading)
      return false;

   if(InpRequireDemoAccount && mode != ACCOUNT_TRADE_MODE_DEMO)
      return false;

   return true;
}

bool MarketGuardsPass()
{
   MqlTick tick;
   if(!SymbolInfoTick(_Symbol, tick))
      return false;

   double point = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   if(point <= 0.0 || (tick.ask - tick.bid) / point > InpMaxSpreadPoints)
      return false;

   if(DailyLossLimitReached())
   {
      Print("AI SMART TRADER: daily loss limit reached; new entries blocked.");
      return false;
   }

   return true;
}

//+------------------------------------------------------------------+
int CountOurPositions()
{
   int count = 0;
   for(int i = PositionsTotal() - 1; i >= 0; --i)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;

      if(PositionGetString(POSITION_SYMBOL) == _Symbol &&
         (ulong)PositionGetInteger(POSITION_MAGIC) == InpMagicNumber)
         ++count;
   }
   return count;
}

//+------------------------------------------------------------------+
bool DailyLossLimitReached()
{
   MqlDateTime nowParts;
   TimeToStruct(TimeCurrent(), nowParts);
   nowParts.hour = 0;
   nowParts.min = 0;
   nowParts.sec = 0;
   datetime dayStart = StructToTime(nowParts);

   if(!HistorySelect(dayStart, TimeCurrent()))
      return true; // Fail closed if today's account history cannot be read.

   double realised = 0.0;
   for(int i = 0; i < HistoryDealsTotal(); ++i)
   {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         continue;

      realised += HistoryDealGetDouble(deal, DEAL_PROFIT);
      realised += HistoryDealGetDouble(deal, DEAL_SWAP);
      realised += HistoryDealGetDouble(deal, DEAL_COMMISSION);
   }

   double floating = 0.0;
   for(int i = PositionsTotal() - 1; i >= 0; --i)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;
      if(PositionGetString(POSITION_SYMBOL) == _Symbol &&
         (ulong)PositionGetInteger(POSITION_MAGIC) == InpMagicNumber)
         floating += PositionGetDouble(POSITION_PROFIT);
   }

   double referenceEquity = AccountInfoDouble(ACCOUNT_BALANCE);
   if(referenceEquity <= 0.0)
      return true;

   double lossLimit = referenceEquity * InpDailyLossLimitPercent / 100.0;
   return (realised + floating) <= -lossLimit;
}

//+------------------------------------------------------------------+
//+------------------------------------------------------------------+
//| Adaptive risk: protect capital first, scale up only with evidence |
//+------------------------------------------------------------------+
struct SClosedPositionResult
{
   ulong positionId;
   double entryVolume;
   double exitVolume;
   double netResult;
   datetime latestExitTime;
};

int FindPositionResult(SClosedPositionResult &items[], ulong positionId)
{
   for(int i=0; i<ArraySize(items); ++i)
      if(items[i].positionId == positionId)
         return i;
   return -1;
}

void SortPositionResultsNewestFirst(SClosedPositionResult &items[])
{
   int total=ArraySize(items);
   for(int i=0; i<total-1; ++i)
   {
      int newest=i;
      for(int j=i+1; j<total; ++j)
         if(items[j].latestExitTime > items[newest].latestExitTime)
            newest=j;
      if(newest != i)
      {
         SClosedPositionResult temp=items[i];
         items[i]=items[newest];
         items[newest]=temp;
      }
   }
}

//+------------------------------------------------------------------+
//| Adaptive risk: aggregate partial exits into completed positions  |
//+------------------------------------------------------------------+
double GetAdaptiveRiskPercent()
{
   double baseRisk = InpRiskPercent;
   if(!InpAdaptiveRisk)
      return baseRisk;

   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   if(equity <= 0.0)
      return 0.0;

   UpdateTrackedEquityPeak();
   if(trackedEquityPeak <= 0.0)
      return 0.0;

   double drawdownPercent = 100.0 * (trackedEquityPeak - equity) / trackedEquityPeak;
   if(drawdownPercent >= InpDrawdownHaltPercent)
   {
      Print("AI SMART TRADER: adaptive risk halted by peak-equity drawdown ",
            DoubleToString(drawdownPercent, 2), "%.");
      return 0.0;
   }

   datetime historyFrom = TimeCurrent() - 90 * 86400;
   // Load full history so positions opened before the 90-day window can
   // still be recognised as fully closed inside the window.
   if(!HistorySelect(0, TimeCurrent()))
      return MathMin(baseRisk, InpMaxRiskPercent) * 0.5;

   SClosedPositionResult positions[];
   int totalDeals=HistoryDealsTotal();

   for(int i=0; i<totalDeals; ++i)
   {
      ulong deal=HistoryDealGetTicket(i);
      if(deal == 0)
         continue;

      if(HistoryDealGetString(deal, DEAL_SYMBOL) != _Symbol ||
         (ulong)HistoryDealGetInteger(deal, DEAL_MAGIC) != InpMagicNumber)
         continue;

      ENUM_DEAL_ENTRY entryType=
         (ENUM_DEAL_ENTRY)HistoryDealGetInteger(deal, DEAL_ENTRY);
      if(entryType != DEAL_ENTRY_IN && entryType != DEAL_ENTRY_OUT &&
         entryType != DEAL_ENTRY_OUT_BY && entryType != DEAL_ENTRY_INOUT)
         continue;

      ulong positionId=(ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(positionId == 0)
         continue;

      int index=FindPositionResult(positions, positionId);
      if(index < 0)
      {
         index=ArraySize(positions);
         if(ArrayResize(positions,index+1) != index+1)
            return MathMin(baseRisk, InpMaxRiskPercent) * 0.5;
         positions[index].positionId=positionId;
         positions[index].entryVolume=0.0;
         positions[index].exitVolume=0.0;
         positions[index].netResult=0.0;
         positions[index].latestExitTime=0;
      }

      double volume=HistoryDealGetDouble(deal, DEAL_VOLUME);
      if(entryType == DEAL_ENTRY_IN)
         positions[index].entryVolume += volume;
      else if(entryType == DEAL_ENTRY_OUT || entryType == DEAL_ENTRY_OUT_BY)
      {
         positions[index].exitVolume += volume;
         datetime exitTime=(datetime)HistoryDealGetInteger(deal, DEAL_TIME);
         if(exitTime > positions[index].latestExitTime)
            positions[index].latestExitTime=exitTime;
      }
      else if(entryType == DEAL_ENTRY_INOUT)
      {
         // Reversal deal closes the prior side and opens a new side.
         positions[index].exitVolume += volume;
         positions[index].entryVolume += volume;
         datetime reversalTime=(datetime)HistoryDealGetInteger(deal, DEAL_TIME);
         if(reversalTime > positions[index].latestExitTime)
            positions[index].latestExitTime=reversalTime;
      }

      // Include entry and exit commissions/fees as well as realised P/L.
      positions[index].netResult += HistoryDealGetDouble(deal, DEAL_PROFIT) +
                                    HistoryDealGetDouble(deal, DEAL_SWAP) +
                                    HistoryDealGetDouble(deal, DEAL_COMMISSION) +
                                    HistoryDealGetDouble(deal, DEAL_FEE);
   }

   SClosedPositionResult completed[];
   for(int i=0; i<ArraySize(positions); ++i)
   {
      double tolerance=MathMax(0.00000001, positions[i].entryVolume*0.0000001);
      if(positions[i].entryVolume > 0.0 &&
         positions[i].exitVolume + tolerance >= positions[i].entryVolume &&
         positions[i].latestExitTime >= historyFrom)
      {
         int n=ArraySize(completed);
         if(ArrayResize(completed,n+1) != n+1)
            return MathMin(baseRisk, InpMaxRiskPercent) * 0.5;
         completed[n]=positions[i];
      }
   }

   SortPositionResultsNewestFirst(completed);

   double grossProfit=0.0;
   double grossLoss=0.0;
   double netProfit=0.0;
   int sampleCount=0;
   int consecutiveLosses=0;
   bool countingLossStreak=true;

   for(int i=0; i<ArraySize(completed) && sampleCount<10; ++i)
   {
      double result=completed[i].netResult;
      netProfit += result;
      if(result > 0.0)
         grossProfit += result;
      else if(result < 0.0)
         grossLoss += MathAbs(result);

      if(countingLossStreak)
      {
         if(result < 0.0)
            consecutiveLosses++;
         else if(result > 0.0)
            countingLossStreak=false;
      }
      sampleCount++;
   }

   double risk=baseRisk;
   if(consecutiveLosses >= 4)
   {
      datetime latestExitTime=completed[0].latestExitTime;
      MqlDateTime latestParts,currentParts;
      TimeToStruct(latestExitTime,latestParts);
      TimeToStruct(TimeCurrent(),currentParts);
      bool sameBrokerDay=(latestParts.year == currentParts.year &&
                          latestParts.mon == currentParts.mon &&
                          latestParts.day == currentParts.day);
      if(sameBrokerDay)
      {
         Print("AI SMART TRADER: four consecutive losing positions; entries paused until next broker day.");
         return 0.0;
      }
      risk=MathMin(risk,MathMax(0.10,baseRisk*0.25));
   }
   if(consecutiveLosses >= 2)
      risk=MathMin(risk,MathMax(0.10,baseRisk*0.50));
   else if(consecutiveLosses == 1)
      risk=MathMin(risk,baseRisk*0.75);

   if(drawdownPercent >= InpDrawdownReducePercent)
      risk=MathMin(risk,baseRisk*0.50);

   // A winning streak alone never increases risk. Scale up only after
   // ten distinct completed positions with positive net P/L and PF.
   if(consecutiveLosses == 0 && drawdownPercent < 0.5 &&
      sampleCount >= 10 && netProfit > 0.0 && grossLoss > 0.0 &&
      grossProfit/grossLoss >= InpRecentProfitFactorMin)
   {
      risk=MathMin(InpMaxRiskPercent,baseRisk*InpRiskIncreaseFactor);
   }

   return MathMax(0.0,MathMin(risk,InpMaxRiskPercent));
}

//+------------------------------------------------------------------+
void OpenRiskManagedPosition(ENUM_SCALP_SIGNAL signal)
{
   MqlTick tick;
   double atr[];
   ArraySetAsSeries(atr, true);

   if(!SymbolInfoTick(_Symbol, tick) || CopyBuffer(atrHandle, 0, 0, 2, atr) < 2)
      return;

   double entry = (signal == SCALP_BUY ? tick.ask : tick.bid);
   double stopDistance = atr[1] * InpATRStopMultiplier;
   if(stopDistance <= 0.0)
      return;

   double sl = (signal == SCALP_BUY ? entry - stopDistance : entry + stopDistance);
   double tpDistance = stopDistance * InpRewardRisk;
   double tp = (signal == SCALP_BUY ? entry + tpDistance : entry - tpDistance);

   int digits = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   sl = NormalizeDouble(sl, digits);
   tp = NormalizeDouble(tp, digits);

   double minStop = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) *
                    SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   if(MathAbs(entry - sl) < minStop || MathAbs(tp - entry) < minStop)
      return;

   double oneLotLoss = 0.0;
   ENUM_ORDER_TYPE orderType = (signal == SCALP_BUY ? ORDER_TYPE_BUY : ORDER_TYPE_SELL);
   if(!OrderCalcProfit(orderType, _Symbol, 1.0, entry, sl, oneLotLoss))
      return;

   oneLotLoss = MathAbs(oneLotLoss);
   if(oneLotLoss <= 0.0)
      return;

   double effectiveRiskPercent = GetAdaptiveRiskPercent();
   if(effectiveRiskPercent <= 0.0)
   {
      Print("AI SMART TRADER: adaptive risk manager blocked this entry.");
      return;
   }
   double riskMoney = AccountInfoDouble(ACCOUNT_EQUITY) * effectiveRiskPercent / 100.0;
   double rawVolume = riskMoney / oneLotLoss;
   double minVolume = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxVolume = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);

   if(step <= 0.0 || rawVolume < minVolume)
   {
      Print("AI SMART TRADER: calculated volume is below broker minimum; trade skipped.");
      return;
   }

   double volume = MathMin(maxVolume, MathFloor(rawVolume / step) * step);
   int volumeDigits = 2;
   if(step < 0.01) volumeDigits = 3;
   if(step < 0.001) volumeDigits = 4;
   volume = NormalizeDouble(volume, volumeDigits);

   bool sent = false;
   if(signal == SCALP_BUY)
      sent = trade.Buy(volume, _Symbol, 0.0, sl, tp, "AI Smart Trader EMA pullback");
   else
      sent = trade.Sell(volume, _Symbol, 0.0, sl, tp, "AI Smart Trader EMA pullback");

   if(!sent)
      Print("AI SMART TRADER: order failed. Retcode=", trade.ResultRetcode(),
            " ", trade.ResultRetcodeDescription());
   else
      Print("AI SMART TRADER: order submitted. Volume=", volume,
            " effective risk=", DoubleToString(effectiveRiskPercent, 3),
            "% SL=", sl, " TP=", tp);
}
//+------------------------------------------------------------------+
