//+------------------------------------------------------------------+
//| Verify persisted Dukascopy custom-symbol history after restart   |
//+------------------------------------------------------------------+
#property strict
void OnStart()
{
   Print("MT5_PATH_DIAGNOSTIC: terminal=",TerminalInfoString(TERMINAL_PATH),
         " data=",TerminalInfoString(TERMINAL_DATA_PATH),
         " common=",TerminalInfoString(TERMINAL_COMMONDATA_PATH),
         " server=",AccountInfoString(ACCOUNT_SERVER));
   const string symbol="XAUUSD.DUKA";
   bool is_custom=false;
   bool exists=SymbolExist(symbol,is_custom);
   Print("CUSTOM_SYMBOL_RESTART_CHECK: exists=",exists,
         " custom=",is_custom);
   if(!exists || !is_custom)
   {
      Print("CUSTOM_SYMBOL_RESTART_CHECK_FAILED: symbol missing or not custom.");
      return;
   }
   if(!SymbolSelect(symbol,true))
   {
      Print("CUSTOM_SYMBOL_RESTART_CHECK_FAILED: SymbolSelect error=",GetLastError());
      return;
   }
   MqlRates rates[];
   int copied=CopyRates(symbol,PERIOD_M1,0,86454,rates);
   Print("CUSTOM_SYMBOL_RESTART_HISTORY: copied=",copied);
   if(copied<10000)
      Print("CUSTOM_SYMBOL_RESTART_CHECK_FAILED: insufficient persisted M1 bars.");
   else
      Print("CUSTOM_SYMBOL_RESTART_CHECK_PASSED: persisted M1 history is readable.");
}
//+------------------------------------------------------------------+
