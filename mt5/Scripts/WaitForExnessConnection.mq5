//+------------------------------------------------------------------+
//| AI SMART TRADER - Exness connection preflight                    |
//+------------------------------------------------------------------+
#property strict
#property script_show_inputs

input int InpTimeoutSeconds = 180;

void OnStart()
{
   ulong started=GetTickCount64();
   Print("EXNESS_PREFLIGHT_STARTED");
   while((GetTickCount64()-started) < (ulong)InpTimeoutSeconds*1000)
   {
      bool connected=(bool)TerminalInfoInteger(TERMINAL_CONNECTED);
      long login=AccountInfoInteger(ACCOUNT_LOGIN);
      string server=AccountInfoString(ACCOUNT_SERVER);
      long mode=AccountInfoInteger(ACCOUNT_TRADE_MODE);
      Print("EXNESS_PREFLIGHT_STATUS connected=",connected,
            " login_present=",(login>0),
            " server=",server,
            " trade_mode=",mode);
      if(connected && login>0 && server=="Exness-MT5Trial10")
      {
         Print("EXNESS_PREFLIGHT_SUCCESS: authenticated demo session confirmed.");
         return;
      }
      Sleep(5000);
   }
   Print("EXNESS_PREFLIGHT_FAILURE: terminal did not authenticate to the expected Exness demo server before timeout.");
}
//+------------------------------------------------------------------+
