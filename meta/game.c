// Starts a game and ends once it is over. Windows tells it about every program
// the game starts, so it sleeps nearly all the time. What to do is in the
// environment, see src/backend/running_game.ts.
#define UNICODE
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <appmodel.h>
#include <tlhelp32.h>
#include <winternl.h>
#include <stdlib.h>
#include <wchar.h>

// How long a program like Steam may take to start a game it was asked for
#define ASKED_SECONDS 60
#define PATH_SIZE 32768
#define MAX_PROGRAMS 256

typedef struct {
    int count;
    DWORD ids[MAX_PROGRAMS];
} Programs;

static WCHAR mode[16], folder[PATH_SIZE], program[PATH_SIZE], storeApp[256];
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
        return GetPackageFamilyName(process, &size, name) == ERROR_SUCCESS && Same(name, storeApp);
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

static const WCHAR *askedPath;
static BOOL IsOpenAlready(HANDLE process) { return !IsNew(process) && Same(PathOf(process), askedPath); }

static BOOL IsWebLink(HANDLE process)
{
    typedef NTSTATUS(NTAPI * Query)(HANDLE, int, void *, ULONG, ULONG *);
    Query query = (Query)(void *)GetProcAddress(GetModuleHandleW(L"ntdll"), "NtQueryInformationProcess");
    const ULONG size = 70000;
    UNICODE_STRING *command = malloc(size);
    // 60: its command line
    BOOL isLink = query && command && query(process, 60, command, size, NULL) >= 0 &&
        FindStringOrdinal(FIND_FROMSTART, command->Buffer, command->Length / sizeof(WCHAR), L"http", 4, TRUE) >= 0;
    free(command);
    return isLink;
}

// A program that is already open gets started again to ask it for something,
// and ends at once. Links to websites have nothing to do with a game.
static BOOL IsRequest(HANDLE process)
{
    WCHAR windows[MAX_PATH];
    WCHAR *path = _wcsdup(PathOf(process));
    if (!path) return FALSE;
    GetWindowsDirectoryW(windows, MAX_PATH);
    askedPath = path;
    BOOL isRequest = path[0] && !StartsWith(path, windows) && !IsWebLink(process) && FindAll(IsOpenAlready).count > 0;
    free(path);
    return isRequest;
}

// Windows refuses this to programs in the background, except while Alt is held
static void MoveToFront(HWND window)
{
    keybd_event(VK_MENU, 0, 0, 0);
    SetForegroundWindow(window);
    keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0);
}

static DWORD WINAPI FrontWindow(void *isReady)
{
    // A tool window without a size: it is not seen, nor in the taskbar
    HWND window = CreateWindowExW(WS_EX_TOOLWINDOW, L"STATIC", L"", WS_POPUP | WS_VISIBLE, 0, 0, 0, 0, NULL, NULL, NULL, NULL);
    MoveToFront(window);
    // For a game that is started by its launcher or by a store
    AllowSetForegroundWindow(ASFW_ANY);
    SetEvent(isReady);
    while (window && GetForegroundWindow() == window)
    {
        MSG message;
        while (PeekMessageW(&message, NULL, 0, 0, PM_REMOVE)) DispatchMessageW(&message);
        Sleep(100);
    }
    if (window) DestroyWindow(window);
    return 0;
}

// Windows only shows a new program in front if the one in front started it.
// Zero is minimized by then, so this takes its place until the game opens.
static void HoldFront(void)
{
    HANDLE isReady = CreateEventW(NULL, TRUE, FALSE, NULL);
    HANDLE thread = CreateThread(NULL, 0, FrontWindow, isReady, 0, NULL);
    if (!thread) return;
    WaitForSingleObject(isReady, 2000);
    CloseHandle(thread);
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

static void BringToFront(const Programs *games)
{
    DWORD front = 0;
    GetWindowThreadProcessId(GetForegroundWindow(), &front);
    if (Contains(games, front)) return;
    Search search = {games, NULL};
    EnumWindows(IsWindowOfGame, (LPARAM)&search);
    if (search.window) MoveToFront(search.window);
    else HoldFront();
}

// Waits until no program of the game runs. Says whether there was one.
static BOOL Follow(void)
{
    BOOL isFound = FALSE;
    for (;;)
    {
        Programs found = Find();
        if (!found.count) return isFound;
        isFound = TRUE;
        HANDLE process = OpenProcess(SYNCHRONIZE, FALSE, found.ids[0]);
        if (process)
        {
            WaitForSingleObject(process, INFINITE);
            CloseHandle(process);
        }
        // Not allowed for a program with more rights
        else Sleep(1000);
    }
}

static HANDLE running[MAX_PROGRAMS];
static int runningCount;

static void RemoveEnded(void)
{
    int kept = 0;
    for (int i = 0; i < runningCount; i++)
    {
        if (WaitForSingleObject(running[i], 0) == WAIT_OBJECT_0) CloseHandle(running[i]);
        else running[kept++] = running[i];
    }
    runningCount = kept;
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

static void PrintError(DWORD error)
{
    WCHAR text[512];
    char output[1536];
    DWORD written;
    int length = (int)FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, NULL, error, 0, text, 512, NULL);
    length = WideCharToMultiByte(CP_UTF8, 0, text, length, output, sizeof(output), NULL, NULL);
    WriteFile(GetStdHandle(STD_ERROR_HANDLE), output, length, &written, NULL);
}

static int Run(void)
{
    STARTUPINFOW startup = {sizeof(startup)};
    PROCESS_INFORMATION first;
    startup.dwFlags = STARTF_USESTDHANDLES;
    startup.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
    startup.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
    startup.hStdError = GetStdHandle(STD_ERROR_HANDLE);
    HoldFront();
    if (!CreateProcessW(NULL, Arguments(), NULL, NULL, TRUE, CREATE_SUSPENDED, NULL, NULL, &startup, &first))
    {
        PrintError(GetLastError());
        return 1;
    }

    // Everything it starts belongs to the same job, which reports to the port
    HANDLE port = CreateIoCompletionPort(INVALID_HANDLE_VALUE, NULL, 0, 1);
    HANDLE job = CreateJobObjectW(NULL, NULL);
    JOBOBJECT_ASSOCIATE_COMPLETION_PORT jobPort = {job, port};
    SetInformationJobObject(job, JobObjectAssociateCompletionPortInformation, &jobPort, sizeof(jobPort));
    AssignProcessToJobObject(job, first.hProcess);
    // The command of a store ends with Zero, a game does not
    if (!IsGame(first.hProcess)) EndWithThis(first.hProcess);
    // One for the list, which closes it, and one for the exit code
    DuplicateHandle(GetCurrentProcess(), first.hProcess, GetCurrentProcess(), &running[runningCount++], 0, FALSE, DUPLICATE_SAME_ACCESS);
    ResumeThread(first.hThread);
    CloseHandle(first.hThread);

    BOOL isAsked = FALSE;
    for (;;)
    {
        DWORD message;
        ULONG_PTR key;
        OVERLAPPED *value;
        // Every start and end wakes this up, the time is only for a lost one
        while (GetQueuedCompletionStatus(port, &message, &key, &value, runningCount ? 5000 : 0))
        {
            DWORD id = (DWORD)(ULONG_PTR)value;
            if (message == JOB_OBJECT_MSG_NEW_PROCESS && id != first.dwProcessId)
            {
                HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, id);
                if (process && IsGame(process) && runningCount < MAX_PROGRAMS)
                {
                    running[runningCount++] = process;
                    isAsked = FALSE;
                }
                else if (process)
                {
                    if (IsRequest(process)) isAsked = TRUE;
                    CloseHandle(process);
                }
            }
            RemoveEnded();
        }
        RemoveEnded();
        if (runningCount) continue;

        // Programs which something else started for the game
        if (Follow()) isAsked = FALSE;
        else if (!isAsked) break;
        else
        {
            isAsked = FALSE;
            for (int i = 0; i < ASKED_SECONDS && !Find().count; i++) Sleep(1000);
        }
    }

    DWORD code = 0;
    GetExitCodeProcess(first.hProcess, &code);
    return (int)code;
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE previous, WCHAR *command, int show)
{
    WCHAR number[32];
    Take(L"ZERO_GAME_MODE", mode, 16);
    Take(L"ZERO_GAME_FOLDER", folder, PATH_SIZE);
    Take(L"ZERO_GAME_PROGRAM", program, PATH_SIZE);
    Take(L"ZERO_GAME_APP", storeApp, 256);
    Take(L"ZERO_GAME_SINCE", number, 32);
    since = _wcstoui64(number, NULL, 10);

    if (Same(mode, L"run")) return Run();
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
    if (!Same(mode, L"watch")) return 1;

    Programs games;
    while (!(games = Find()).count) Sleep(1000);
    DWORD written;
    WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), "started\n", 8, &written, NULL);
    BringToFront(&games);
    Follow();
    return 0;
}
