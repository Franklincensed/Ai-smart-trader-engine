//+------------------------------------------------------------------+
//| AI SMART TRADER - Gold Continuous Scalper                         |
//| Initial EA foundation: demo-first, XAUUSD-only, closed-bar logic  |
//+------------------------------------------------------------------+
#property strict
#property version   "1.000"
#property description "AI SMART TRADER Gold-only continuous scalper foundation"

// Native MqlTradeRequest execution avoids an external Standard Library dependency.
MqlTradeResult lastTradeResult;

// ---- Safety and execution controls --------------------------------
input bool   InpEnableExecution       = false;  // Enables real terminal execution only when separately authorised
input bool   InpEnableTesterExecution  = false;  // Tester-only simulated orders; never enables broker trading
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
input ENUM_TIMEFRAMES InpTriggerTimeframe = PERIOD_M1;
input int    InpTriggerEMA             = 9;
input double InpM1MinBodyRatio         = 0.35;
input double InpM1MaxExtensionATR      = 0.65;
input int    InpM1SetupExpiryBars      = 4;
input int    InpFastEMA                = 9;
input int    InpPullbackEMA            = 21;
input int    InpTrendEMA               = 50;
input int    InpATRPeriod              = 14;
input double InpATRStopMultiplier      = 1.5;
input double InpRewardRisk             = 1.5;
input int    InpScanSeconds            = 2;
input bool   InpEnablePullbackStrategy  = true;
input bool   InpEnableMomentumStrategy  = true;
input bool   InpEnableBreakoutStrategy  = true;
input int    InpMomentumRSIPeriod       = 14;
input double InpMomentumRSIBuyLevel     = 55.0;
input double InpMomentumRSISellLevel    = 45.0;
input int    InpBreakoutLookbackBars    = 8;
input double InpBreakoutATRBuffer       = 0.10;

enum ENUM_SCALP_SIGNAL
{
   SCALP_NONE = 0,
   SCALP_BUY  = 1,
   SCALP_SELL = -1
};

int fastEmaHandle = INVALID_HANDLE;
int pullbackEmaHandle = INVALID_HANDLE;
int trendEmaHandle = INVALID_HANDLE;
int atrHandle = INVALID_HANDLE;
int triggerEmaHandle = INVALID_HANDLE;
int triggerAtrHandle = INVALID_HANDLE;
int momentumRsiHandle = INVALID_HANDLE;
datetime lastProcessedEntryBar = 0;
datetime lastProcessedTriggerBar = 0;
datetime pendingSetupBarTime = 0;
ENUM_SCALP_SIGNAL pendingSignal = SCALP_NONE;
string pendingStrategyName = "";
int pendingTriggerBarsRemaining = 0;
double trackedEquityPeak = 0.0;
string equityPeakKey = "";


//+------------------------------------------------------------------+
int OnInit()
{
   if(StringFind(_Symbol, InpGoldSymbolPrefix) != 0)
   {
      Print("AI SMART TRADER: rejected chart symbol ", _Symbol,
            ". This EA is restricted to ", InpGoldSymbolPrefix, " symbols.");
      return INIT_FAILED;
   }

   if(InpRequireDemoAccount && !MQLInfoInteger(MQL_TESTER) &&
      AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO)
   {
      Print("AI SMART TRADER: demo account required. Execution is disabled.");
      return INIT_FAILED;
   }

   if(!MQLInfoInteger(MQL_TESTER) &&
      AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL &&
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
      InpATRStopMultiplier <= 0.0 || InpRewardRisk <= 0.0 ||
      InpTriggerEMA < 2 || InpM1MinBodyRatio <= 0.0 || InpM1MinBodyRatio > 1.0 ||
      InpM1MaxExtensionATR <= 0.0 || InpM1SetupExpiryBars < 1 || InpM1SetupExpiryBars > 4 ||
      InpMomentumRSIPeriod < 2 || InpMomentumRSIBuyLevel <= 50.0 ||
      InpMomentumRSIBuyLevel >= 100.0 || InpMomentumRSISellLevel <= 0.0 ||
      InpMomentumRSISellLevel >= 50.0 || InpBreakoutLookbackBars < 3 ||
      InpBreakoutLookbackBars > 30 || InpBreakoutATRBuffer < 0.0 ||
      (!InpEnablePullbackStrategy && !InpEnableMomentumStrategy && !InpEnableBreakoutStrategy))
   {
      Print("AI SMART TRADER: invalid risk or execution inputs.");
      return INIT_PARAMETERS_INCORRECT;
   }

   fastEmaHandle = iMA(_Symbol, InpEntryTimeframe, InpFastEMA, 0, MODE_EMA, PRICE_CLOSE);
   pullbackEmaHandle = iMA(_Symbol, InpEntryTimeframe, InpPullbackEMA, 0, MODE_EMA, PRICE_CLOSE);
   trendEmaHandle = iMA(_Symbol, InpTrendTimeframe, InpTrendEMA, 0, MODE_EMA, PRICE_CLOSE);
   atrHandle = iATR(_Symbol, InpEntryTimeframe, InpATRPeriod);
   triggerEmaHandle = iMA(_Symbol, InpTriggerTimeframe, InpTriggerEMA, 0, MODE_EMA, PRICE_CLOSE);
   triggerAtrHandle = iATR(_Symbol, InpTriggerTimeframe, InpATRPeriod);
   momentumRsiHandle = iRSI(_Symbol, InpEntryTimeframe, InpMomentumRSIPeriod, PRICE_CLOSE);

   if(fastEmaHandle == INVALID_HANDLE || pullbackEmaHandle == INVALID_HANDLE ||
      trendEmaHandle == INVALID_HANDLE || atrHandle == INVALID_HANDLE ||
      triggerEmaHandle == INVALID_HANDLE || triggerAtrHandle == INVALID_HANDLE ||
      momentumRsiHandle == INVALID_HANDLE)
   {
      Print("AI SMART TRADER: failed to create indicator handles.");
      return INIT_FAILED;
   }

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
   if(triggerEmaHandle != INVALID_HANDLE) IndicatorRelease(triggerEmaHandle);
   if(triggerAtrHandle != INVALID_HANDLE) IndicatorRelease(triggerAtrHandle);
   if(momentumRsiHandle != INVALID_HANDLE) IndicatorRelease(momentumRsiHandle);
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

   // A new completed M5 setup can arm one short-lived M1 entry opportunity.
   datetime entryBar=iTime(_Symbol,InpEntryTimeframe,0);
   if(entryBar>0 && entryBar!=lastProcessedEntryBar)
   {
      lastProcessedEntryBar=entryBar;
      pendingSignal=SCALP_NONE;
      pendingStrategyName="";
      pendingTriggerBarsRemaining=0;

      string strategyName="";
      ENUM_SCALP_SIGNAL setup=GetM5StrategySignal(strategyName);
      if(setup!=SCALP_NONE)
      {
         pendingSignal=setup;
         pendingStrategyName=strategyName;
         pendingSetupBarTime=entryBar;
         pendingTriggerBarsRemaining=InpM1SetupExpiryBars;
         Print("AI SMART TRADER: ",(setup==SCALP_BUY ? "BUY" : "SELL"),
               " M5 setup armed; waiting for M1 confirmation.");
      }
   }

   if(pendingSignal==SCALP_NONE)
      return;

   // M1 is checked once per newly opened bar; decisions use the candle
   // that has just closed, never the still-forming M1 candle.
   datetime triggerBar=iTime(_Symbol,InpTriggerTimeframe,0);
   if(triggerBar<=0 || triggerBar==lastProcessedTriggerBar)
      return;
   lastProcessedTriggerBar=triggerBar;

   // Ignore the M1 candle that closed at the same boundary as the M5 setup.
   // Only evaluate fully completed M1 candles that began after setup activation.
   datetime closedTriggerBar=iTime(_Symbol,InpTriggerTimeframe,1);
   if(closedTriggerBar<pendingSetupBarTime)
      return;

   ENUM_SCALP_SIGNAL confirmed=GetM1EntryConfirmation(pendingSignal);
   if(confirmed==SCALP_NONE)
   {
      pendingTriggerBarsRemaining--;
      if(pendingTriggerBarsRemaining<=0)
      {
         Print("AI SMART TRADER: M5 setup expired without M1 confirmation.");
         pendingSignal=SCALP_NONE;
         pendingStrategyName="";
      }
      return;
   }

   pendingSignal=SCALP_NONE;
   string confirmedStrategy=pendingStrategyName;
   pendingStrategyName="";
   pendingTriggerBarsRemaining=0;
   string direction=(confirmed==SCALP_BUY ? "BUY" : "SELL");
   Print("AI SMART TRADER candidate: ",direction," ",_Symbol,
         " — ",confirmedStrategy," setup + M1 momentum confirmed.");

   if(!ExecutionPermissionGranted())
      return;
   if(!MarketGuardsPass())
      return;
   if(CountOurPositions()>=InpMaxPositions)
      return;

   OpenRiskManagedPosition(confirmed,confirmedStrategy);
}

//+------------------------------------------------------------------+
//| Strategy router: accept only one unambiguous M5 strategy signal   |
//+------------------------------------------------------------------+
ENUM_SCALP_SIGNAL GetM5StrategySignal(string &strategyName)
{
   ENUM_SCALP_SIGNAL selected=SCALP_NONE;
   int matches=0;
   string selectedName="";

   if(InpEnablePullbackStrategy)
   {
      ENUM_SCALP_SIGNAL s=GetTrendPullbackSignal();
      if(s!=SCALP_NONE) { selected=s; selectedName="EMA pullback"; matches++; }
   }
   if(InpEnableMomentumStrategy)
   {
      ENUM_SCALP_SIGNAL s=GetMomentumContinuationSignal();
      if(s!=SCALP_NONE) { selected=s; selectedName="RSI momentum"; matches++; }
   }
   if(InpEnableBreakoutStrategy)
   {
      ENUM_SCALP_SIGNAL s=GetRangeBreakoutSignal();
      if(s!=SCALP_NONE) { selected=s; selectedName="range breakout"; matches++; }
   }

   // If strategies disagree or overlap, stand aside rather than double-count
   // correlated evidence or arbitrarily selecting one signal.
   if(matches!=1)
   {
      if(matches>1)
         Print("AI SMART TRADER: multiple M5 strategies fired; conflict/overlap filter rejected setup.");
      strategyName="";
      return SCALP_NONE;
   }

   strategyName=selectedName;
   return selected;
}

//+------------------------------------------------------------------+
//| Momentum: M5 EMA direction + RSI strength + directional candle   |
//+------------------------------------------------------------------+
ENUM_SCALP_SIGNAL GetMomentumContinuationSignal()
{
   MqlRates rates[];
   double fast[];
   double slow[];
   double trend[];
   double rsi[];
   double atr[];
   ArraySetAsSeries(rates,true);
   ArraySetAsSeries(fast,true);
   ArraySetAsSeries(slow,true);
   ArraySetAsSeries(trend,true);
   ArraySetAsSeries(rsi,true);
   ArraySetAsSeries(atr,true);

   if(CopyRates(_Symbol,InpEntryTimeframe,0,3,rates)<3 ||
      CopyBuffer(fastEmaHandle,0,0,3,fast)<3 ||
      CopyBuffer(pullbackEmaHandle,0,0,3,slow)<3 ||
      CopyBuffer(trendEmaHandle,0,0,3,trend)<3 ||
      CopyBuffer(momentumRsiHandle,0,0,3,rsi)<3 ||
      CopyBuffer(atrHandle,0,0,3,atr)<3)
      return SCALP_NONE;

   MqlRates context[];
   ArraySetAsSeries(context,true);
   if(CopyRates(_Symbol,InpTrendTimeframe,0,3,context)<3)
      return SCALP_NONE;

   double range=rates[1].high-rates[1].low;
   if(range<=0.0 || atr[1]<=0.0)
      return SCALP_NONE;
   double bodyRatio=MathAbs(rates[1].close-rates[1].open)/range;

   bool upContext=context[1].close>trend[1];
   bool downContext=context[1].close<trend[1];
   bool bullish=rates[1].close>rates[1].open &&
                rates[1].close>fast[1] && fast[1]>slow[1] &&
                rsi[1]>=InpMomentumRSIBuyLevel &&
                rsi[1]>rsi[2] && bodyRatio>=InpM1MinBodyRatio;
   bool bearish=rates[1].close<rates[1].open &&
                rates[1].close<fast[1] && fast[1]<slow[1] &&
                rsi[1]<=InpMomentumRSISellLevel &&
                rsi[1]<rsi[2] && bodyRatio>=InpM1MinBodyRatio;

   if(upContext && bullish) return SCALP_BUY;
   if(downContext && bearish) return SCALP_SELL;
   return SCALP_NONE;
}

//+------------------------------------------------------------------+
//| Breakout: close beyond prior completed range with M15 trend bias  |
//+------------------------------------------------------------------+
ENUM_SCALP_SIGNAL GetRangeBreakoutSignal()
{
   MqlRates rates[];
   MqlRates context[];
   double trend[];
   double atr[];
   ArraySetAsSeries(rates,true);
   ArraySetAsSeries(context,true);
   ArraySetAsSeries(trend,true);
   ArraySetAsSeries(atr,true);

   int needed=InpBreakoutLookbackBars+2;
   if(CopyRates(_Symbol,InpEntryTimeframe,0,needed,rates)<needed ||
      CopyRates(_Symbol,InpTrendTimeframe,0,3,context)<3 ||
      CopyBuffer(trendEmaHandle,0,0,3,trend)<3 ||
      CopyBuffer(atrHandle,0,0,3,atr)<3 || atr[1]<=0.0)
      return SCALP_NONE;

   double rangeHigh=rates[2].high;
   double rangeLow=rates[2].low;
   for(int i=3;i<needed;++i)
   {
      rangeHigh=MathMax(rangeHigh,rates[i].high);
      rangeLow=MathMin(rangeLow,rates[i].low);
   }

   double buffer=atr[1]*InpBreakoutATRBuffer;
   bool upContext=context[1].close>trend[1];
   bool downContext=context[1].close<trend[1];
   if(upContext && rates[1].close>rangeHigh+buffer &&
      rates[1].close>rates[1].open)
      return SCALP_BUY;
   if(downContext && rates[1].close<rangeLow-buffer &&
      rates[1].close<rates[1].open)
      return SCALP_SELL;
   return SCALP_NONE;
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
//| M1 timing: directional close, candle strength and anti-chase cap  |
//+------------------------------------------------------------------+
ENUM_SCALP_SIGNAL GetM1EntryConfirmation(ENUM_SCALP_SIGNAL setup)
{
   MqlRates rates[];
   double ema[];
   double atr[];
   ArraySetAsSeries(rates,true);
   ArraySetAsSeries(ema,true);
   ArraySetAsSeries(atr,true);

   if(CopyRates(_Symbol,InpTriggerTimeframe,0,3,rates)<3 ||
      CopyBuffer(triggerEmaHandle,0,0,3,ema)<3 ||
      CopyBuffer(triggerAtrHandle,0,0,3,atr)<3 ||
      atr[1]<=0.0)
      return SCALP_NONE;

   double range=rates[1].high-rates[1].low;
   if(range<=0.0)
      return SCALP_NONE;

   double body=MathAbs(rates[1].close-rates[1].open);
   double bodyRatio=body/range;
   double extension=MathAbs(rates[1].close-ema[1])/atr[1];
   if(bodyRatio<InpM1MinBodyRatio || extension>InpM1MaxExtensionATR)
      return SCALP_NONE;

   if(setup==SCALP_BUY)
   {
      bool bullishCandle=rates[1].close>rates[1].open;
      bool closesNearHigh=(rates[1].high-rates[1].close)/range<=0.30;
      bool momentumBreak=rates[1].close>rates[2].high;
      if(bullishCandle && closesNearHigh && momentumBreak &&
         rates[1].close>ema[1])
         return SCALP_BUY;
   }
   else if(setup==SCALP_SELL)
   {
      bool bearishCandle=rates[1].close<rates[1].open;
      bool closesNearLow=(rates[1].close-rates[1].low)/range<=0.30;
      bool momentumBreak=rates[1].close<rates[2].low;
      if(bearishCandle && closesNearLow && momentumBreak &&
         rates[1].close<ema[1])
         return SCALP_SELL;
   }

   return SCALP_NONE;
}

//+------------------------------------------------------------------+
bool ExecutionPermissionGranted()
{
   // Strategy Tester uses a separate opt-in. It never authorises terminal/broker orders.
   if(MQLInfoInteger(MQL_TESTER))
      return InpEnableTesterExecution;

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
int GetVolumeDigits(double step)
{
   for(int digits=0; digits<=8; ++digits)
      if(MathAbs(step-NormalizeDouble(step,digits)) < 0.000000001)
         return digits;
   return 8;
}

double AlignPriceToTick(double price, bool roundUp)
{
   double tickSize=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE);
   if(tickSize<=0.0)
      tickSize=SymbolInfoDouble(_Symbol,SYMBOL_POINT);
   if(tickSize<=0.0)
      return 0.0;

   double units=price/tickSize;
   double aligned=(roundUp ? MathCeil(units-1e-10) : MathFloor(units+1e-10))*tickSize;
   return NormalizeDouble(aligned,(int)SymbolInfoInteger(_Symbol,SYMBOL_DIGITS));
}

bool IsTradeRetcodeSuccessful(uint code)
{
   return (code==TRADE_RETCODE_DONE ||
           code==TRADE_RETCODE_DONE_PARTIAL ||
           code==TRADE_RETCODE_PLACED);
}

string TradeRetcodeDescription(uint code)
{
   if(code==TRADE_RETCODE_DONE) return "Request completed";
   if(code==TRADE_RETCODE_DONE_PARTIAL) return "Request partially completed";
   if(code==TRADE_RETCODE_PLACED) return "Order placed";
   if(code==TRADE_RETCODE_REQUOTE) return "Requote";
   if(code==TRADE_RETCODE_REJECT) return "Request rejected";
   if(code==TRADE_RETCODE_INVALID) return "Invalid request";
   if(code==TRADE_RETCODE_INVALID_VOLUME) return "Invalid volume";
   if(code==TRADE_RETCODE_INVALID_PRICE) return "Invalid price";
   if(code==TRADE_RETCODE_INVALID_STOPS) return "Invalid stops";
   if(code==TRADE_RETCODE_TRADE_DISABLED) return "Trading disabled";
   if(code==TRADE_RETCODE_MARKET_CLOSED) return "Market closed";
   if(code==TRADE_RETCODE_NO_MONEY) return "Insufficient funds";
   if(code==TRADE_RETCODE_PRICE_CHANGED) return "Price changed";
   if(code==TRADE_RETCODE_PRICE_OFF) return "No quotes";
   if(code==TRADE_RETCODE_TOO_MANY_REQUESTS) return "Too many requests";
   return "Trade server retcode " + IntegerToString((int)code);
}

//+------------------------------------------------------------------+
void OpenRiskManagedPosition(ENUM_SCALP_SIGNAL signal, string strategyName)
{
   MqlTick tick;
   double atr[];
   ArraySetAsSeries(atr,true);

   if(!SymbolInfoTick(_Symbol,tick) ||
      CopyBuffer(atrHandle,0,0,2,atr)<2 ||
      tick.ask<=0.0 || tick.bid<=0.0 || tick.ask<tick.bid)
      return;

   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) ||
      !MQLInfoInteger(MQL_TRADE_ALLOWED) ||
      !AccountInfoInteger(ACCOUNT_TRADE_ALLOWED))
   {
      Print("AI SMART TRADER: terminal, EA or account trading permission is disabled.");
      return;
   }

   ENUM_SYMBOL_TRADE_MODE symbolMode=
      (ENUM_SYMBOL_TRADE_MODE)SymbolInfoInteger(_Symbol,SYMBOL_TRADE_MODE);
   if(symbolMode==SYMBOL_TRADE_MODE_DISABLED ||
      (signal==SCALP_BUY && symbolMode==SYMBOL_TRADE_MODE_SHORTONLY) ||
      (signal==SCALP_SELL && symbolMode==SYMBOL_TRADE_MODE_LONGONLY) ||
      symbolMode==SYMBOL_TRADE_MODE_CLOSEONLY)
   {
      Print("AI SMART TRADER: broker symbol trade mode does not allow this entry.");
      return;
   }

   double entry=(signal==SCALP_BUY ? tick.ask : tick.bid);
   double stopDistance=atr[1]*InpATRStopMultiplier;
   if(stopDistance<=0.0 || atr[1]<=0.0)
      return;

   double rawSL=(signal==SCALP_BUY ? entry-stopDistance : entry+stopDistance);
   double rawTPDistance=stopDistance*InpRewardRisk;
   double rawTP=(signal==SCALP_BUY ? entry+rawTPDistance : entry-rawTPDistance);

   // Align protective prices to the broker's tradable tick grid.
   double sl=(signal==SCALP_BUY ? AlignPriceToTick(rawSL,false) : AlignPriceToTick(rawSL,true));
   double tp=(signal==SCALP_BUY ? AlignPriceToTick(rawTP,true) : AlignPriceToTick(rawTP,false));
   if(sl<=0.0 || tp<=0.0)
      return;

   double point=SymbolInfoDouble(_Symbol,SYMBOL_POINT);
   long stopsLevel=SymbolInfoInteger(_Symbol,SYMBOL_TRADE_STOPS_LEVEL);
   long freezeLevel=SymbolInfoInteger(_Symbol,SYMBOL_TRADE_FREEZE_LEVEL);
   double minDistance=(double)MathMax(stopsLevel,freezeLevel)*point;
   if(point<=0.0 ||
      (signal==SCALP_BUY && (sl>=entry || tp<=entry ||
                            entry-sl<minDistance || tp-entry<minDistance)) ||
      (signal==SCALP_SELL && (sl<=entry || tp>=entry ||
                             sl-entry<minDistance || entry-tp<minDistance)))
   {
      Print("AI SMART TRADER: SL/TP violates broker stop or freeze distance.");
      return;
   }

   ENUM_ORDER_TYPE orderType=(signal==SCALP_BUY ? ORDER_TYPE_BUY : ORDER_TYPE_SELL);
   double oneLotLoss=0.0;
   if(!OrderCalcProfit(orderType,_Symbol,1.0,entry,sl,oneLotLoss))
   {
      Print("AI SMART TRADER: unable to calculate one-lot stop loss. Error=",GetLastError());
      return;
   }
   oneLotLoss=MathAbs(oneLotLoss);
   if(oneLotLoss<=0.0)
      return;

   double effectiveRiskPercent=GetAdaptiveRiskPercent();
   if(effectiveRiskPercent<=0.0)
   {
      Print("AI SMART TRADER: adaptive risk manager blocked this entry.");
      return;
   }

   double equity=AccountInfoDouble(ACCOUNT_EQUITY);
   double riskMoney=equity*effectiveRiskPercent/100.0;
   double rawVolume=riskMoney/oneLotLoss;
   double minVolume=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MIN);
   double maxVolume=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MAX);
   double step=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_STEP);
   if(equity<=0.0 || minVolume<=0.0 || maxVolume<minVolume || step<=0.0 ||
      rawVolume<minVolume)
   {
      Print("AI SMART TRADER: risk-sized volume is below broker minimum or symbol volume data is invalid.");
      return;
   }

   // Always round volume down; never exceed the risk-derived size.
   double volume=MathFloor((rawVolume+1e-12)/step)*step;
   volume=MathMin(volume,maxVolume);
   volume=NormalizeDouble(volume,GetVolumeDigits(step));
   if(volume<minVolume || volume>maxVolume)
   {
      Print("AI SMART TRADER: normalized volume is outside broker limits.");
      return;
   }

   double requiredMargin=0.0;
   if(!OrderCalcMargin(orderType,_Symbol,volume,entry,requiredMargin) ||
      requiredMargin<=0.0)
   {
      Print("AI SMART TRADER: margin calculation failed. Error=",GetLastError());
      return;
   }

   double freeMargin=AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   // Keep a 10% free-margin reserve after the estimated order margin.
   if(freeMargin<=0.0 || requiredMargin>freeMargin*0.90)
   {
      Print("AI SMART TRADER: insufficient free margin with safety reserve. Required=",
            DoubleToString(requiredMargin,2)," Free=",DoubleToString(freeMargin,2));
      return;
   }

   long fillingFlags=0;
   long executionMode=0;
   if(!SymbolInfoInteger(_Symbol,SYMBOL_FILLING_MODE,fillingFlags) ||
      !SymbolInfoInteger(_Symbol,SYMBOL_TRADE_EXEMODE,executionMode))
   {
      Print("AI SMART TRADER: could not read broker execution/filling modes.");
      return;
   }

   ENUM_ORDER_TYPE_FILLING filling=ORDER_FILLING_RETURN;
   if((fillingFlags & SYMBOL_FILLING_FOK)!=0)
      filling=ORDER_FILLING_FOK;
   else if((fillingFlags & SYMBOL_FILLING_IOC)!=0)
      filling=ORDER_FILLING_IOC;
   else if(executionMode==SYMBOL_TRADE_EXECUTION_MARKET)
   {
      Print("AI SMART TRADER: broker has no supported market-order filling mode.");
      return;
   }

   MqlTradeRequest request={};
   ZeroMemory(lastTradeResult);
   request.action=TRADE_ACTION_DEAL;
   request.symbol=_Symbol;
   request.magic=InpMagicNumber;
   request.volume=volume;
   request.type=(signal==SCALP_BUY ? ORDER_TYPE_BUY : ORDER_TYPE_SELL);
   request.price=(signal==SCALP_BUY ? tick.ask : tick.bid);
   request.sl=sl;
   request.tp=tp;
   request.deviation=20;
   request.type_filling=filling;
   request.type_time=ORDER_TIME_GTC;
   request.comment=StringSubstr("AI Smart Trader "+strategyName,0,31);

   bool sent=OrderSend(request,lastTradeResult);
   uint retcode=lastTradeResult.retcode;
   if(!sent || !IsTradeRetcodeSuccessful(retcode))
   {
      Print("AI SMART TRADER: order not confirmed. Bool=",sent,
            " Retcode=",retcode," ",TradeRetcodeDescription(retcode),
            " LastError=",GetLastError());
      return;
   }

   Print("AI SMART TRADER: broker accepted order request. Volume=",volume,
         " Risk=",DoubleToString(effectiveRiskPercent,3),
         "% Margin=",DoubleToString(requiredMargin,2),
         " SL=",sl," TP=",tp," Retcode=",retcode);
}
//+------------------------------------------------------------------+
