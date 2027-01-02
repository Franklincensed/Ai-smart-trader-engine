//+------------------------------------------------------------------+
//| Export native Exness XAUUSD history from an authenticated MT5    |
//+------------------------------------------------------------------+
#property strict
#property script_show_inputs

input string InpExpectedServer = "Exness-MT5Trial10";
input int InpLookbackDays = 90;
input string InpSymbol = "XAUUSD";

bool ExportPeriod(const ENUM_TIMEFRAMES timeframe,const string label,
                  const datetime from,const datetime to)
{
   MqlRates rates[];
   ArraySetAsSeries(rates,false);
   ResetLastError();
   int copied=CopyRates(InpSymbol,timeframe,from,to,rates);
   if(copied<=0)
   {
      Print("EXNESS_HISTORY_EXPORT_FAILED: timeframe=",label,
            " copied=",copied," error=",GetLastError());
      return false;
   }
   string filename="exness_xauusd_"+label+".csv";
   int handle=FileOpen(filename,FILE_WRITE|FILE_CSV|FILE_ANSI,',');
   if(handle==INVALID_HANDLE)
   {
      Print("EXNESS_HISTORY_EXPORT_FAILED: cannot create ",filename,
            " error=",GetLastError());
      return false;
   }
   FileWrite(handle,"epoch_seconds","open","high","low","close",
             "tick_volume","spread","real_volume");
   for(int i=0;i<copied;i++)
      FileWrite(handle,(long)rates[i].time,
                DoubleToString(rates[i].open,_Digits),
                DoubleToString(rates[i].high,_Digits),
                DoubleToString(rates[i].low,_Digits),
                DoubleToString(rates[i].close,_Digits),
                (long)rates[i].tick_volume,(int)rates[i].spread,
                (long)rates[i].real_volume);
   FileClose(handle);
   Print("EXNESS_HISTORY_EXPORT_SUCCESS: symbol=",InpSymbol,
         " timeframe=",label," bars=",copied,
         " first=",TimeToString(rates[0].time,TIME_DATE|TIME_MINUTES),
         " last=",TimeToString(rates[copied-1].time,TIME_DATE|TIME_MINUTES),
         " file=",filename);
   return true;
}

void OnStart()
{
   Print("EXNESS_HISTORY_EXPORT_STARTED");
   ulong started=GetTickCount64();
   ulong lastStatus=0;
   while(!TerminalInfoInteger(TERMINAL_CONNECTED) &&
         GetTickCount64()-started<300000)
   {
      if(GetTickCount64()-lastStatus>=15000)
      {
         Print("EXNESS_HISTORY_WAIT: connected=",
               (bool)TerminalInfoInteger(TERMINAL_CONNECTED),
               " login_present=",(AccountInfoInteger(ACCOUNT_LOGIN)>0),
               " server=",AccountInfoString(ACCOUNT_SERVER));
         lastStatus=GetTickCount64();
      }
      Sleep(1000);
   }
   string server=AccountInfoString(ACCOUNT_SERVER);
   long login=AccountInfoInteger(ACCOUNT_LOGIN);
   long mode=AccountInfoInteger(ACCOUNT_TRADE_MODE);
   Print("EXNESS_HISTORY_ACCOUNT_CHECK: connected=",
         (bool)TerminalInfoInteger(TERMINAL_CONNECTED),
         " login_present=",(login>0)," server=",server," trade_mode=",mode);
   if(!TerminalInfoInteger(TERMINAL_CONNECTED) || login<=0 ||
      server!=InpExpectedServer || mode!=ACCOUNT_TRADE_MODE_DEMO)
   {
      Print("EXNESS_HISTORY_EXPORT_ABORTED: expected authenticated Exness demo account.");
      return;
   }
   if(InpLookbackDays<1 || InpLookbackDays>3650)
   {
      Print("EXNESS_HISTORY_EXPORT_ABORTED: invalid lookback.");
      return;
   }
   if(!SymbolSelect(InpSymbol,true))
   {
      Print("EXNESS_HISTORY_EXPORT_ABORTED: cannot select broker symbol ",
            InpSymbol," error=",GetLastError());
      return;
   }
   datetime to=TimeTradeServer();
   if(to<=0) to=TimeCurrent();
   datetime from=to-(datetime)InpLookbackDays*86400;
   bool ok=true;
   ok=ExportPeriod(PERIOD_M1,"M1",from,to) && ok;
   ok=ExportPeriod(PERIOD_M5,"M5",from,to) && ok;
   ok=ExportPeriod(PERIOD_M15,"M15",from,to) && ok;
   ok=ExportPeriod(PERIOD_H1,"H1",from,to) && ok;
   ok=ExportPeriod(PERIOD_H4,"H4",from,to) && ok;
   if(ok) Print("EXNESS_HISTORY_EXPORT_COMPLETE: all five native XAUUSD timeframes exported.");
   else Print("EXNESS_HISTORY_EXPORT_INCOMPLETE: inspect per-timeframe diagnostics.");
}
//+------------------------------------------------------------------+
