// Starts a game and ends once it is over: when no program of the game runs, and
// Steam was not asked for one that is still to come. Windows tells it about
// every program the game and Steam start, so it sleeps nearly all the time.
// What to do is in the environment, see src/backend/running_game.ts.
#define UNICODE
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <appmodel.h>
#include <tlhelp32.h>
#include <winternl.h>
#include <stdlib.h>
#include <wchar.h>

#define PATH_SIZE 32768
#define MAX_PROGRAMS 256

typedef struct {
    int count;
    DWORD ids[MAX_PROGRAMS];
} Programs;

static WCHAR mode[16], folder[PATH_SIZE], program[PATH_SIZE], storeApp[256], steam[PATH_SIZE], steamId[32];
static ULONGLONG since;

// The game must not get these
static void Take(const WCHAR *name, WCHAR *value, DWORD size)
{
    DWORD length = GetEnvironmentVariableW(name, value, size);
    // Zero without a value, more than the size if it does not fit
    if (!length || length >= size) value[0] = 0;
    SetEnvironmentVariableW(name, NULL);
}

static BOOL Same(const WCHAR *a, const WCHAR *b)
{
    return CompareStringOrdinal(a, -1, b, -1, TRUE) == CSTR_EQUAL;
}

static BOOL StartsWith(const WCHAR *path, const WCHAR *start)
{
    int length = (int)wcslen(start);
    return length && (int)wcslen(path) >= length && CompareStringOrdinal(path, length, start, length, TRUE) == CSTR_EQUAL;
}

// Only one at a time is needed, so they share the memory
static const WCHAR *PathOf(HANDLE process)
{
    static WCHAR path[PATH_SIZE];
    DWORD size = PATH_SIZE;
    if (!QueryFullProcessImageNameW(process, 0, path, &size)) path[0] = 0;
    return path;
}

static BOOL IsNew(HANDLE process)
{
    FILETIME start, end, kernel, user;
    if (!GetProcessTimes(process, &start, &end, &kernel, &user)) return FALSE;
    return (((ULONGLONG)start.dwHighDateTime << 32) | start.dwLowDateTime) >= since;
}

static BOOL IsGame(HANDLE process)
{
    if (!IsNew(process)) return FALSE;
    if (storeApp[0])
    {
        WCHAR name[256];
        UINT32 size = 256;
        if (GetPackageFamilyName(process, &size, name) != ERROR_SUCCESS || !Same(name, storeApp)) return FALSE;
        // Windows runs programs of its own for an app, and keeps them for a while
        WCHAR windows[MAX_PATH + 1];
        UINT length = GetWindowsDirectoryW(windows, MAX_PATH);
        wcscpy(windows + length, L"\\");
        return !StartsWith(PathOf(process), windows);
    }
    const WCHAR *path = PathOf(process);
    if (!path[0]) return FALSE;
    if (program[0])
    {
        const WCHAR *slash = wcsrchr(path, L'\\');
        return Same(program, path) || Same(program, slash ? slash + 1 : path);
    }
    return StartsWith(path, folder);
}

// The programs of the user, without services
static Programs FindAll(BOOL (*matches)(HANDLE process))
{
    Programs found = {0};
    DWORD ours = 0, session;
    PROCESSENTRY32W entry = {sizeof(entry)};
    HANDLE list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (list == INVALID_HANDLE_VALUE) return found;
    ProcessIdToSessionId(GetCurrentProcessId(), &ours);
    for (BOOL isOne = Process32FirstW(list, &entry); isOne && found.count < MAX_PROGRAMS; isOne = Process32NextW(list, &entry))
    {
        if (!ProcessIdToSessionId(entry.th32ProcessID, &session) || session != ours) continue;
        HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, entry.th32ProcessID);
        if (!process) continue;
        if (matches(process)) found.ids[found.count++] = entry.th32ProcessID;
        CloseHandle(process);
    }
    CloseHandle(list);
    return found;
}

static Programs Find(void) { return FindAll(IsGame); }

static BOOL Contains(const Programs *programs, DWORD id)
{
    for (int i = 0; i < programs->count; i++)
        if (programs->ids[i] == id) return TRUE;
    return FALSE;
}

static void Print(DWORD output, const WCHAR *text)
{
    char bytes[2048];
    DWORD written;
    int length = WideCharToMultiByte(CP_UTF8, 0, text, -1, bytes, sizeof(bytes), NULL, NULL);
    if (length) WriteFile(GetStdHandle(output), bytes, length - 1, &written, NULL);
}

static BOOL Has(const WCHAR *text, const WCHAR *part)
{
    return FindStringOrdinal(FIND_FROMSTART, text, -1, part, -1, TRUE) >= 0;
}

static BOOL HasSteamId(const WCHAR *text)
{
    size_t length = wcslen(steamId);
    if (!length) return FALSE;
    for (const WCHAR *found = wcsstr(text, steamId); found; found = wcsstr(found + 1, steamId))
        if ((found == text || !iswdigit(found[-1])) && !iswdigit(found[length])) return TRUE;
    return FALSE;
}

// Stores are asked for a game with a link or, like Steam, with its number
static BOOL IsOrder(HANDLE process)
{
    typedef NTSTATUS(NTAPI * Query)(HANDLE, int, void *, ULONG, ULONG *);
    Query query = (Query)(void *)GetProcAddress(GetModuleHandleW(L"ntdll"), "NtQueryInformationProcess");
    const ULONG size = 70000;
    // With room for the end of the text
    UNICODE_STRING *command = calloc(1, size + sizeof(WCHAR));
    BOOL isOrder = FALSE;
    // 60: its command line
    if (query && command && query(process, 60, command, size, NULL) >= 0 && command->Buffer)
    {
        WCHAR *line = command->Buffer;
        line[command->Length / sizeof(WCHAR)] = 0;
        isOrder = Same(PathOf(process), steam) && HasSteamId(line) && (Has(line, L"launch") || Has(line, L"://run"));
        WCHAR *link = wcsstr(line, L"://");
        if (isOrder) Print(STD_ERROR_HANDLE, L"Zero: Steam was asked for the game\n");
        else if (link && !Has(line, L"http"))
        {
            // What follows can be private
            while (link > line && (iswalnum(link[-1]) || wcschr(L".+-", link[-1]))) link--;
            link[wcscspn(link, L"?& \"")] = 0;
            if (wcslen(link) > 200) link[200] = 0;
            Print(STD_ERROR_HANDLE, L"Zero: something was asked for ");
            Print(STD_ERROR_HANDLE, link);
            Print(STD_ERROR_HANDLE, L"\n");
        }
    }
    free(command);
    return isOrder;
}

// Windows refuses this to programs in the background, except while Alt is held
static void MoveToFront(HWND window)
{
    keybd_event(VK_MENU, 0, 0, 0);
    SetForegroundWindow(window);
    keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0);
}

typedef struct {
    const Programs *games;
    HWND window;
} Search;

static BOOL CALLBACK IsWindowOfGame(HWND window, LPARAM value)
{
    Search *search = (Search *)value;
    DWORD id = 0;
    GetWindowThreadProcessId(window, &id);
    if (!IsWindowVisible(window) || GetWindow(window, GW_OWNER) || !Contains(search->games, id)) return TRUE;
    search->window = window;
    return FALSE;
}

static BOOL ShowGame(const Programs *games)
{
    Search search = {games, NULL};
    EnumWindows(IsWindowOfGame, (LPARAM)&search);
    if (search.window) MoveToFront(search.window);
    return !!search.window;
}

static BOOL HasWindow(const Programs *games)
{
    Search search = {games, NULL};
    EnumWindows(IsWindowOfGame, (LPARAM)&search);
    return !!search.window;
}

static HWND holder;
// Those which something else started, they do not get to the front by themselves
static Programs expected;

static void CALLBACK WhenWindowChanged(HWINEVENTHOOK hook, DWORD event, HWND window, LONG object, LONG child, DWORD thread, DWORD time)
{
    if (event == EVENT_SYSTEM_FOREGROUND)
    {
        if (window != holder) PostQuitMessage(0);
        return;
    }
    DWORD id = 0;
    if (object != OBJID_WINDOW || !window) return;
    GetWindowThreadProcessId(window, &id);
    if (Contains(&expected, id) && ShowGame(&expected)) PostQuitMessage(0);
}

static DWORD WINAPI FrontWindow(void *isReady)
{
    // A tool window without a size: it is not seen, nor in the taskbar
    holder = CreateWindowExW(WS_EX_TOOLWINDOW, L"STATIC", L"", WS_POPUP | WS_VISIBLE, 0, 0, 0, 0, NULL, NULL, NULL, NULL);
    MoveToFront(holder);
    // For a game that is started by its launcher or by a store
    AllowSetForegroundWindow(ASFW_ANY);
    HWINEVENTHOOK front = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, NULL, WhenWindowChanged, 0, 0, WINEVENT_OUTOFCONTEXT);
    HWINEVENTHOOK shown = expected.count ? SetWinEventHook(EVENT_OBJECT_SHOW, EVENT_OBJECT_SHOW, NULL, WhenWindowChanged, 0, 0, WINEVENT_OUTOFCONTEXT) : NULL;
    SetEvent(isReady);
    // Its window may have opened just before
    if (holder && GetForegroundWindow() == holder && !(expected.count && ShowGame(&expected)))
    {
        MSG message;
        while (GetMessageW(&message, NULL, 0, 0) > 0) DispatchMessageW(&message);
    }
    if (shown) UnhookWinEvent(shown);
    if (front) UnhookWinEvent(front);
    if (holder) DestroyWindow(holder);
    return 0;
}

// Windows only shows a new program in front if the one in front started it.
// Zero is minimized by then, so this takes its place until the game opens.
static HANDLE HoldFront(void)
{
    HANDLE isReady = CreateEventW(NULL, TRUE, FALSE, NULL);
    HANDLE thread = CreateThread(NULL, 0, FrontWindow, isReady, 0, NULL);
    if (thread) WaitForSingleObject(isReady, 2000);
    return thread;
}

static void BringToFront(const Programs *games)
{
    DWORD front = 0;
    GetWindowThreadProcessId(GetForegroundWindow(), &front);
    if (Contains(games, front) || ShowGame(games)) return;
    expected = *games;
    HoldFront();
}

// Everything started by the programs in the group is reported to the port
static HANDLE port, group;
// A program of the game ran
static BOOL isSeen;
// What a script starts can be anywhere, so all of it counts
static BOOL isScript;
// What asks a launcher for the game. That can run other programs of the game
// first, or start it twice, so the game is the one with a window.
static HANDLE order;

static BOOL IsGroupActive(void)
{
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION info;
    return QueryInformationJobObject(group, JobObjectBasicAccountingInformation, &info, sizeof(info), NULL) && info.ActiveProcesses;
}

static struct {
    HANDLE process, wait;
} running[MAX_PROGRAMS];
static int runningCount;

static void CALLBACK WhenEnded(void *unused, BOOLEAN isTimeout)
{
    PostQueuedCompletionStatus(port, 0, 0, NULL);
}

// Takes over the handle
static BOOL Count(HANDLE process)
{
    HANDLE wait;
    if (runningCount < MAX_PROGRAMS && RegisterWaitForSingleObject(&wait, process, WhenEnded, NULL, INFINITE, WT_EXECUTEONLYONCE))
    {
        running[runningCount].process = process;
        running[runningCount++].wait = wait;
        return TRUE;
    }
    CloseHandle(process);
    return FALSE;
}

static void RemoveEnded(void)
{
    int kept = 0;
    for (int i = 0; i < runningCount; i++)
    {
        if (WaitForSingleObject(running[i].process, 0) != WAIT_OBJECT_0)
        {
            running[kept++] = running[i];
            continue;
        }
        UnregisterWaitEx(running[i].wait, INVALID_HANDLE_VALUE);
        CloseHandle(running[i].process);
    }
    runningCount = kept;
}

static BOOL IsSteam(HANDLE process) { return Same(PathOf(process), steam); }

// The port hears when it closes
static BOOL IsSteamOpen(void)
{
    static HANDLE process, wait;
    if (process)
    {
        if (WaitForSingleObject(process, 0) == WAIT_TIMEOUT) return TRUE;
        UnregisterWaitEx(wait, INVALID_HANDLE_VALUE);
        CloseHandle(process);
        process = NULL;
    }
    Programs open = FindAll(IsSteam);
    for (int i = 0; i < open.count && !process; i++)
    {
        process = OpenProcess(SYNCHRONIZE, FALSE, open.ids[i]);
        if (!process || RegisterWaitForSingleObject(&wait, process, WhenEnded, NULL, INFINITE, WT_EXECUTEONLYONCE)) continue;
        CloseHandle(process);
        process = NULL;
    }
    return open.count > 0;
}

static volatile LONG isWatched;

static void CALLBACK WhenSteamChanged(void *unused, BOOLEAN isTimeout)
{
    InterlockedExchange(&isWatched, FALSE);
    PostQueuedCompletionStatus(port, 0, 0, NULL);
}

// The game Steam says is running, or 0. The next change is reported to the port.
static DWORD SteamGame(void)
{
    static HKEY key;
    static HANDLE hasChanged;
    DWORD game = 0, size = sizeof(game);
    if (!key)
    {
        HANDLE wait;
        if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Valve\\Steam", 0, KEY_QUERY_VALUE | KEY_NOTIFY, &key)) return 0;
        hasChanged = CreateEventW(NULL, FALSE, FALSE, NULL);
        RegisterWaitForSingleObject(&wait, hasChanged, WhenSteamChanged, NULL, INFINITE, WT_EXECUTEDEFAULT);
    }
    // Before reading, so that no change is missed
    if (!InterlockedExchange(&isWatched, TRUE))
        RegNotifyChangeKeyValue(key, FALSE, REG_NOTIFY_CHANGE_LAST_SET | REG_NOTIFY_THREAD_AGNOSTIC, hasChanged, TRUE);
    return RegGetValueW(key, NULL, L"RunningAppID", RRF_RT_REG_DWORD, NULL, &game, &size) ? 0 : game;
}

// Waits until no program of the game runs and none is to come
static void Follow(BOOL isOrdered, BOOL isInFront)
{
    for (;;)
    {
        RemoveEnded();
        BOOL isRunning = runningCount > 0;
        if (!isRunning)
        {
            // Something else may have started a program of the game
            Programs found = Find();
            isRunning = found.count > 0;
            if (isRunning) isSeen = TRUE;
            for (int i = 0; i < found.count; i++)
            {
                HANDLE process = OpenProcess(SYNCHRONIZE, FALSE, found.ids[i]);
                if (process) Count(process);
            }
        }
        // Steam can run a setup from the folder of the game first, and says
        // which program is the game
        BOOL isGame = !isOrdered || !steam[0] || SteamGame() == wcstoul(steamId, NULL, 10);
        if (isOrdered && order)
        {
            DWORD code;
            if (GetExitCodeProcess(order, &code) && code && code != STILL_ACTIVE) return;
            Programs games = Find();
            isGame = HasWindow(&games);
        }
        if ((isRunning && isGame) || (isOrdered && steam[0] && !IsSteamOpen())) isOrdered = FALSE;
        if (!isInFront && !isOrdered && isRunning)
        {
            Programs games = Find();
            isInFront = TRUE;
            BringToFront(&games);
        }

        DWORD time = isOrdered && order ? 1000 : INFINITE;
        if (!runningCount)
        {
            // Windows does not report programs with more rights, nor those
            // which something else starts. Steam says when it is about to.
            if (isRunning || (isOrdered && isGame)) time = 1000;
            else if (!isOrdered && !(isScript && IsGroupActive())) time = 0;
        }

        DWORD message;
        ULONG_PTR key;
        OVERLAPPED *value;
        if (!GetQueuedCompletionStatus(port, &message, &key, &value, time))
        {
            if (!time) return;
            continue;
        }
        if (message != JOB_OBJECT_MSG_NEW_PROCESS) continue;
        HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, (DWORD)(ULONG_PTR)value);
        if (!process) continue;
        if (IsGame(process))
        {
            isSeen = TRUE;
            Count(process);
            continue;
        }
        if (IsNew(process) && IsOrder(process)) isOrdered = TRUE;
        CloseHandle(process);
    }
}

// Steam says that a game is over once it is done with it. Says whether Steam
// was closed, it stays for another game.
static BOOL CloseSteam(void)
{
    WCHAR command[PATH_SIZE + 16];
    STARTUPINFOW startup = {sizeof(startup)};
    PROCESS_INFORMATION started;
    Programs open = FindAll(IsSteam);
    for (int i = 0; i < open.count; i++)
    {
        HANDLE process = OpenProcess(SYNCHRONIZE, FALSE, open.ids[i]);
        if (process) Count(process);
    }
    for (DWORD game; (game = SteamGame()) != 0; RemoveEnded())
    {
        DWORD message;
        ULONG_PTR key;
        OVERLAPPED *value;
        if (game != wcstoul(steamId, NULL, 10)) return FALSE;
        // It was closed by someone else
        if (!runningCount) return TRUE;
        GetQueuedCompletionStatus(port, &message, &key, &value, INFINITE);
    }
    wcscpy(command, L"\"");
    wcscat(command, steam);
    wcscat(command, L"\" -shutdown");
    return CreateProcessW(NULL, command, NULL, NULL, FALSE, 0, NULL, NULL, &startup, &started);
}

// Only this one, not what it starts
static void EndWithThis(HANDLE process)
{
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = {0};
    HANDLE job = CreateJobObjectW(NULL, NULL);
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
    SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof(limits));
    AssignProcessToJobObject(job, process);
}

// As they were given, quotes included
static WCHAR *Arguments(void)
{
    WCHAR *line = GetCommandLineW();
    WCHAR *end = line[0] == L'"' ? wcschr(line + 1, L'"') : wcschr(line, L' ');
    if (!end) return _wcsdup(L"");
    end++;
    while (*end == L' ') end++;
    return _wcsdup(end);
}

static int Run(void)
{
    STARTUPINFOW startup = {sizeof(startup)};
    PROCESS_INFORMATION first;
    startup.dwFlags = STARTF_USESTDHANDLES;
    startup.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
    startup.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
    startup.hStdError = GetStdHandle(STD_ERROR_HANDLE);
    HANDLE front = HoldFront();
    WCHAR *line = Arguments();
    // Commands of stores and scripts open no window, a game made of text needs it
    DWORD hide = line && StartsWith(line[0] == L'"' ? line + 1 : line, folder) ? 0 : CREATE_NO_WINDOW;
    if (!CreateProcessW(NULL, line, NULL, NULL, TRUE, CREATE_SUSPENDED | hide, NULL, NULL, &startup, &first))
    {
        WCHAR text[512] = L"";
        FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, NULL, GetLastError(), 0, text, 512, NULL);
        Print(STD_ERROR_HANDLE, text);
        return 1;
    }

    DWORD code = 0;
    if (Same(mode, L"start"))
    {
        // Nothing is followed: it ends with an error, or once a window opens
        HANDLE ends[] = {first.hProcess, front};
        ResumeThread(first.hThread);
        if (WaitForMultipleObjects(2, ends, FALSE, INFINITE) == WAIT_OBJECT_0) GetExitCodeProcess(first.hProcess, &code);
        if (!code) WaitForSingleObject(front, INFINITE);
        return (int)code;
    }

    group = CreateJobObjectW(NULL, NULL);
    JOBOBJECT_ASSOCIATE_COMPLETION_PORT groupPort = {group, port};
    SetInformationJobObject(group, JobObjectAssociateCompletionPortInformation, &groupPort, sizeof(groupPort));
    AssignProcessToJobObject(group, first.hProcess);
    // The command of a store ends with Zero, a game does not
    isSeen = IsGame(first.hProcess);
    if (!isSeen) EndWithThis(first.hProcess);
    // It counts even if it is not of the game. The other handle is for its result.
    HANDLE counted;
    if (DuplicateHandle(GetCurrentProcess(), first.hProcess, GetCurrentProcess(), &counted, 0, FALSE, DUPLICATE_SAME_ACCESS)) Count(counted);
    ResumeThread(first.hThread);
    CloseHandle(first.hThread);

    // The windows of Store apps belong to Windows
    if (Same(mode, L"order") && !storeApp[0]) order = first.hProcess;
    Follow(!!order, TRUE);

    GetExitCodeProcess(first.hProcess, &code);
    // The start of a known game can be left to Windows or to a store
    size_t length = wcslen(program);
    BOOL isKnown = storeApp[0] || (length > 4 && Same(program + length - 4, L".exe"));
    if (!code && !isSeen && !order && isKnown) Follow(TRUE, TRUE);
    return (int)code;
}

// A black screen between Zero and the game. It is above everything until a
// window opens, then right behind it, so that nothing else is seen when windows
// come and go. It ends with Zero, which it hears from through its input.
enum { TO_FRONT = WM_APP, END, FADE_MS = 300 };

static HWND cover, lastFront, lastShown;
static BOOL isOnTop, isReturning, isEnding, isInCorner, hasMoved;
static BYTE shade;
static ULONGLONG fadeStart;
static POINT mouse;

static void Place(HWND window, HWND after)
{
    SetWindowPos(window, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}

static void RaiseCover(void)
{
    isOnTop = TRUE;
    lastFront = NULL;
    hasMoved = FALSE;
    GetCursorPos(&mouse);
    Place(cover, HWND_TOPMOST);
}

static void PutBehind(HWND window)
{
    isOnTop = FALSE;
    Place(cover, HWND_NOTOPMOST);
    if (GetWindowLongW(window, GWL_EXSTYLE) & WS_EX_TOPMOST) return;
    Place(window, HWND_TOP);
    Place(cover, window);
}

static BOOL HasSize(HWND window)
{
    RECT area;
    return IsWindowVisible(window) && GetWindowRect(window, &area) && area.right - area.left > 50 && area.bottom - area.top > 50;
}

// The desktop, the taskbar, the start menu and Alt+Tab
static BOOL IsShell(DWORD id, const WCHAR *path)
{
    DWORD shell = 0;
    GetWindowThreadProcessId(GetShellWindow(), &shell);
    return id == shell || Has(path, L"\\SystemApps\\");
}

static void CALLBACK WhenOthersChanged(HWINEVENTHOOK hook, DWORD event, HWND window, LONG object, LONG child, DWORD thread, DWORD time)
{
    if (!window || object != OBJID_WINDOW || child || isReturning || isEnding) return;
    if (event == EVENT_OBJECT_SHOW)
    {
        if (window == cover || GetAncestor(window, GA_ROOT) != window || !HasSize(window)) return;
        if (GetWindowLongW(window, GWL_EXSTYLE) & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)) return;
        lastShown = window;
        if (isOnTop) PutBehind(window);
        return;
    }

    HWND before = lastFront;
    lastFront = window;
    if (window == cover)
    {
        RaiseCover();
        return;
    }
    // The one that lets the game open in front
    if (!HasSize(window)) return;

    DWORD id = 0;
    GetWindowThreadProcessId(window, &id);
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, id);
    BOOL isShell = process && IsShell(id, PathOf(process));
    BOOL isExpected = !isShell && (!process || IsNew(process) || window == lastShown);
    if (process) CloseHandle(process);
    if (!isExpected)
    {
        // Windows chose it because the one in front was closed
        if (before && !IsWindowVisible(before))
        {
            RaiseCover();
            return;
        }
        // The user went to something else
        if (isShell || !isOnTop)
        {
            DestroyWindow(cover);
            return;
        }
    }
    if (isOnTop) PutBehind(window);
}

static void Fade(BOOL isOut)
{
    isEnding = isOut;
    fadeStart = GetTickCount64();
    SetTimer(cover, 1, 10, NULL);
}

static LRESULT CALLBACK CoverProc(HWND window, UINT message, WPARAM first, LPARAM second)
{
    int size = MulDiv(80, GetDpiForWindow(window), 96);
    switch (message)
    {
    case WM_TIMER:
    {
        ULONGLONG passed = GetTickCount64() - fadeStart;
        BOOL isDone = passed >= FADE_MS;
        BYTE part = isDone ? 255 : (BYTE)(passed * 255 / FADE_MS);
        // It can end before it was all black
        if (!isEnding) shade = part;
        SetLayeredWindowAttributes(window, 0, isEnding ? (BYTE)(shade * (255 - part) / 255) : shade, LWA_ALPHA);
        if (!isDone) return 0;
        KillTimer(window, 1);
        if (isEnding) DestroyWindow(window);
        else Print(STD_OUTPUT_HANDLE, L"ready\n");
        return 0;
    }
    case TO_FRONT:
        isReturning = TRUE;
        RaiseCover();
        // Zero opens behind it
        MoveToFront(window);
        AllowSetForegroundWindow(ASFW_ANY);
        Print(STD_OUTPUT_HANDLE, L"front\n");
        return 0;
    case END:
        if (!isEnding) Fade(TRUE);
        return 0;
    case WM_DISPLAYCHANGE:
    {
        // Some games change the resolution
        MONITORINFO monitor = {sizeof(monitor)};
        if (GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor))
            SetWindowPos(window, NULL, monitor.rcMonitor.left, monitor.rcMonitor.top, monitor.rcMonitor.right - monitor.rcMonitor.left, monitor.rcMonitor.bottom - monitor.rcMonitor.top, SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
    }
    case WM_MOUSEMOVE:
    case WM_MOUSELEAVE:
    {
        POINT now;
        GetCursorPos(&now);
        // Windows also sends this without a movement
        if (!hasMoved && now.x == mouse.x && now.y == mouse.y) return 0;
        hasMoved = TRUE;
        ScreenToClient(window, &now);
        BOOL isIn = message == WM_MOUSEMOVE && now.x < size * 2 && now.y < size * 2;
        if (isIn != isInCorner)
        {
            TRACKMOUSEEVENT track = {sizeof(track), TME_LEAVE, window, 0};
            if (isIn) TrackMouseEvent(&track);
            isInCorner = isIn;
            InvalidateRect(window, NULL, TRUE);
        }
        return 0;
    }
    case WM_SETCURSOR:
        SetCursor(hasMoved ? LoadCursorW(NULL, (LPCWSTR)IDC_ARROW) : NULL);
        return TRUE;
    case WM_MOUSEACTIVATE:
        return MA_NOACTIVATE;
    case WM_LBUTTONUP:
        if (isInCorner) DestroyWindow(window);
        return 0;
    case WM_KEYDOWN:
        if (first == VK_ESCAPE) DestroyWindow(window);
        return 0;
    case WM_SYSCOMMAND:
        // Alt alone, which is also used to get to the front
        if ((first & 0xFFF0) == SC_KEYMENU) return 0;
        break;
    case WM_PAINT:
    {
        PAINTSTRUCT paint;
        HDC target = BeginPaint(window, &paint);
        if (isInCorner)
        {
            HGDIOBJ old = SelectObject(target, CreatePen(PS_SOLID, size / 10, RGB(255, 255, 255)));
            MoveToEx(target, size / 2, size / 2, NULL);
            LineTo(target, size * 3 / 2, size * 3 / 2);
            MoveToEx(target, size * 3 / 2, size / 2, NULL);
            LineTo(target, size / 2, size * 3 / 2);
            DeleteObject(SelectObject(target, old));
        }
        EndPaint(window, &paint);
        return 0;
    }
    case WM_DESTROY:
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(window, message, first, second);
}

static DWORD WINAPI ReadCommands(void *unused)
{
    char command;
    DWORD length;
    while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), &command, 1, &length, NULL) && length) PostMessageW(cover, TO_FRONT, 0, 0);
    // Zero closed it, or is gone
    PostMessageW(cover, END, 0, 0);
    return 0;
}

static int Cover(HINSTANCE instance)
{
    FILETIME start, end, kernel, user;
    WNDCLASSW type = {0};
    MONITORINFO monitor = {sizeof(monitor)};
    MSG message;
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    GetProcessTimes(GetCurrentProcess(), &start, &end, &kernel, &user);
    since = ((ULONGLONG)start.dwHighDateTime << 32) | start.dwLowDateTime;

    // Zero is still in front
    if (!GetMonitorInfoW(MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTOPRIMARY), &monitor)) return 1;
    RECT area = monitor.rcMonitor;
    type.lpfnWndProc = CoverProc;
    type.hInstance = instance;
    type.hbrBackground = (HBRUSH)GetStockObject(BLACK_BRUSH);
    type.lpszClassName = L"ZeroCover";
    RegisterClassW(&type);
    cover = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW, type.lpszClassName, L"", WS_POPUP, area.left, area.top, area.right - area.left, area.bottom - area.top, NULL, NULL, instance, NULL);
    if (!cover) return 1;
    SetLayeredWindowAttributes(cover, 0, 0, LWA_ALPHA);
    ShowWindow(cover, SW_SHOW);
    MoveToFront(cover);
    AllowSetForegroundWindow(ASFW_ANY);
    RaiseCover();
    SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, NULL, WhenOthersChanged, 0, 0, WINEVENT_OUTOFCONTEXT);
    SetWinEventHook(EVENT_OBJECT_SHOW, EVENT_OBJECT_SHOW, NULL, WhenOthersChanged, 0, 0, WINEVENT_OUTOFCONTEXT);
    CloseHandle(CreateThread(NULL, 0, ReadCommands, NULL, 0, NULL));
    Fade(FALSE);
    while (GetMessageW(&message, NULL, 0, 0) > 0)
    {
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    return 0;
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE previous, WCHAR *command, int show)
{
    WCHAR number[32];
    Take(L"ZERO_GAME_MODE", mode, 16);
    Take(L"ZERO_GAME_FOLDER", folder, PATH_SIZE);
    Take(L"ZERO_GAME_PROGRAM", program, PATH_SIZE);
    Take(L"ZERO_GAME_APP", storeApp, 256);
    Take(L"ZERO_GAME_SINCE", number, 32);
    Take(L"ZERO_GAME_STEAM", steam, PATH_SIZE);
    Take(L"ZERO_GAME_STEAM_ID", steamId, 32);
    since = _wcstoui64(number, NULL, 10);
    port = CreateIoCompletionPort(INVALID_HANDLE_VALUE, NULL, 0, 1);

    isScript = Same(mode, L"script");
    if (isScript || Same(mode, L"order") || Same(mode, L"run") || Same(mode, L"start")) return Run();
    if (Same(mode, L"end"))
    {
        Programs found = Find();
        for (int i = 0; i < found.count; i++)
        {
            HANDLE process = OpenProcess(PROCESS_TERMINATE, FALSE, found.ids[i]);
            if (!process) continue;
            TerminateProcess(process, 1);
            CloseHandle(process);
        }
        return 0;
    }
    if (Same(mode, L"cover")) return Cover(instance);
    if (Same(mode, L"close")) return CloseSteam() ? 0 : 1;
    if (!Same(mode, L"watch")) return 1;
    Follow(TRUE, FALSE);
    return 0;
}
