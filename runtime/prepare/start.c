/* UE4SSL documented v1 plugin ABI. Only starts this mod's local asset preparer. */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>
static HMODULE module;
static HANDLE process;
BOOL WINAPI DllMain(HINSTANCE h, DWORD reason, LPVOID reserved) {
    (void)reserved;
    if (reason == DLL_PROCESS_ATTACH) module = h;
    return TRUE;
}
__declspec(dllexport) void *ue4ssl_mod_start_v1(const void *context) {
    (void)context;
    wchar_t helper[32768], game[32768], args[32768];
    DWORD a=GetModuleFileNameW(module,helper,32768), b=GetModuleFileNameW(NULL,game,32768);
    if(!a || !b || a>=32740 || b>=32740) return &module;
    wchar_t *end=wcsrchr(helper,L'\\'); if(!end) return &module;
    wcscpy(end,L"\\js\\AssetPrep.exe");
    for(int i=0;i<3;i++){end=wcsrchr(game,L'\\');if(!end)return &module;*end=0;}
    if(swprintf(args,32768,L"\"AssetPrep.exe\" prepare \"%ls\"",game)<0) return &module;
    STARTUPINFOW si={0};si.cb=sizeof(si);PROCESS_INFORMATION pi={0};
    if(CreateProcessW(helper,args,NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,NULL,&si,&pi)){
        CloseHandle(pi.hThread);process=pi.hProcess;
    }else OutputDebugStringW(L"CrystalStreak: could not start local AssetPrep.exe");
    return &module;
}
__declspec(dllexport) void ue4ssl_mod_uninstall_v1(void *instance) {
    (void)instance;if(process){CloseHandle(process);process=NULL;}
}
