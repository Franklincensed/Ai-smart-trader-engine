//+------------------------------------------------------------------+
//| Import Dukascopy M1 CSV into an isolated MT5 custom symbol       |
//| CSV columns: epoch_seconds,open,high,low,close,volume,spread     |
//+------------------------------------------------------------------+
#property strict
#property script_show_inputs

input string InpCsvFile = "dukascopy_xauusd_m1.csv";
input string InpCustomSymbol = "XAUUSD.DUKA";
input int    InpDigits = 3;
input double InpContractSize = 100.0;
input double InpTickSize = 0.001;
input double InpVolumeMin = 0.01;
input double InpVolumeMax = 100.0;
input double InpVolumeStep = 0.01;

void OnStart()
{
   Print("Dukascopy M1 importer started.");
   Print("MT5_PATH_DIAGNOSTIC: terminal=",TerminalInfoString(TERMINAL_PATH),
         " data=",TerminalInfoString(TERMINAL_DATA_PATH),
         " common=",TerminalInfoString(TERMINAL_COMMONDATA_PATH),
         " server=",AccountInfoString(ACCOUNT_SERVER));
   if(StringFind(InpCustomSymbol,"XAUUSD")!=0)
   {
      Print("Importer safety check failed: custom symbol must start with XAUUSD.");
      return;
   }
   if(InpDigits<0 || InpDigits>8 || InpContractSize<=0.0 ||
      InpTickSize<=0.0 || InpVolumeMin<=0.0 ||
      InpVolumeMax<InpVolumeMin || InpVolumeStep<=0.0)
   {
      Print("Importer inputs are invalid.");
      return;
   }

   bool symbolCustom=false;
   bool symbolExists=SymbolExist(InpCustomSymbol,symbolCustom);
   if(symbolExists && !symbolCustom)
   {
      Print("Safety check failed: target name already belongs to a non-custom broker symbol.");
      return;
   }
   if(!symbolExists)
   {
      if(!CustomSymbolCreate(InpCustomSymbol,""))
      {
         Print("CustomSymbolCreate failed: ",GetLastError());
         return;
      }
   }
   if(!SymbolSelect(InpCustomSymbol,true))
   {
      Print("Could not add custom symbol to Market Watch: ",GetLastError());
      return;
   }

   CustomSymbolSetString(InpCustomSymbol,SYMBOL_DESCRIPTION,
                         "Dukascopy XAUUSD BID M1 historical test data");
   CustomSymbolSetString(InpCustomSymbol,SYMBOL_CURRENCY_BASE,"XAU");
   CustomSymbolSetString(InpCustomSymbol,SYMBOL_CURRENCY_PROFIT,"USD");
   CustomSymbolSetString(InpCustomSymbol,SYMBOL_CURRENCY_MARGIN,"USD");
   CustomSymbolSetInteger(InpCustomSymbol,SYMBOL_DIGITS,InpDigits);
   CustomSymbolSetDouble(InpCustomSymbol,SYMBOL_POINT,MathPow(10.0,-InpDigits));
   CustomSymbolSetDouble(InpCustomSymbol,SYMBOL_TRADE_TICK_SIZE,InpTickSize);
   CustomSymbolSetDouble(InpCustomSymbol,SYMBOL_TRADE_CONTRACT_SIZE,InpContractSize);
   CustomSymbolSetDouble(InpCustomSymbol,SYMBOL_VOLUME_MIN,InpVolumeMin);
   CustomSymbolSetDouble(InpCustomSymbol,SYMBOL_VOLUME_MAX,InpVolumeMax);
   CustomSymbolSetDouble(InpCustomSymbol,SYMBOL_VOLUME_STEP,InpVolumeStep);
   CustomSymbolSetInteger(InpCustomSymbol,SYMBOL_TRADE_MODE,SYMBOL_TRADE_MODE_FULL);
   CustomSymbolSetInteger(InpCustomSymbol,SYMBOL_TRADE_EXEMODE,SYMBOL_TRADE_EXECUTION_MARKET);
   CustomSymbolSetInteger(InpCustomSymbol,SYMBOL_FILLING_MODE,
                          SYMBOL_FILLING_FOK|SYMBOL_FILLING_IOC);
   CustomSymbolSetInteger(InpCustomSymbol,SYMBOL_SPREAD_FLOAT,true);

   int handle=FileOpen(InpCsvFile,FILE_READ|FILE_CSV|FILE_ANSI,',');
   if(handle==INVALID_HANDLE)
   {
      Print("Could not open CSV in MQL5/Files: ",InpCsvFile,
            " error=",GetLastError());
      return;
   }

   MqlRates rates[];
   int rows=0;
   datetime previous=0;
   while(!FileIsEnding(handle))
   {
      long epoch=(long)FileReadNumber(handle);
      if(FileIsEnding(handle)) break;
      double open=FileReadNumber(handle);
      double high=FileReadNumber(handle);
      double low=FileReadNumber(handle);
      double close=FileReadNumber(handle);
      double volume=FileReadNumber(handle);
      int spread=(int)FileReadNumber(handle);

      if(epoch<=0 || open<=0 || high<low || high<open || high<close ||
         low>open || low>close || volume<0 || spread<0)
      {
         FileClose(handle);
         Print("Invalid CSV row near record ",rows+1,". Import aborted.");
         return;
      }

      datetime stamp=(datetime)epoch;
      if(stamp%60!=0 || stamp<=previous)
      {
         FileClose(handle);
         Print("CSV timestamps must be strictly increasing M1 epoch seconds. Import aborted.");
         return;
      }

      MqlRates bar={};
      bar.time=stamp;
      bar.open=open;
      bar.high=high;
      bar.low=low;
      bar.close=close;
      bar.tick_volume=(long)MathMax(0.0,volume);
      bar.real_volume=0;
      bar.spread=spread;
      int n=ArraySize(rates);
      if(ArrayResize(rates,n+1)!=n+1)
      {
         FileClose(handle);
         Print("Unable to allocate M1 history buffer.");
         return;
      }
      rates[n]=bar;
      previous=stamp;
      rows++;
   }
   FileClose(handle);

   if(rows<10000)
   {
      Print("Insufficient M1 history: ",rows,
            " rows. Require at least 10,000 completed minutes.");
      return;
   }

   int updated=CustomRatesUpdate(InpCustomSymbol,rates,WHOLE_ARRAY);
   if(updated!=rows)
   {
      Print("CustomRatesUpdate incomplete. expected=",rows,
            " updated=",updated," error=",GetLastError());
      return;
   }

   Print("IMPORT SUCCESS: symbol=",InpCustomSymbol,
         " M1 bars=",updated,
         " from=",TimeToString(rates[0].time,TIME_DATE|TIME_MINUTES),
         " to=",TimeToString(rates[rows-1].time,TIME_DATE|TIME_MINUTES),
         ". Source is Dukascopy BID bars; tester ticks will be modelled, not actual broker ticks.");
}
//+------------------------------------------------------------------+
