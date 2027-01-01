param(
    [string]$Cmd = 'ports',
    [string]$Arg1 = '',
    [string]$Arg2 = '',
    [string]$Arg3 = '',
    [string]$Arg4 = ''
)

if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
    '{"ok":false,"error":"helper_unavailable"}'
    return
}
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

$code = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;

public static class DeskGlazeDevCtl
{
    const int MAX_UTF8_BYTES = 56000;
    const int AF_INET = 2;
    const int AF_INET6 = 23;
    const int TCP_TABLE_OWNER_PID_LISTENER = 3;
    const int UDP_TABLE_OWNER_PID = 1;
    const uint ERROR_NOT_SUPPORTED = 50;
    const uint ERROR_INSUFFICIENT_BUFFER = 122;
    const uint ERROR_NO_DATA = 232;
    const uint ERROR_NOT_FOUND = 1168;
    const uint PROCESS_TERMINATE = 0x0001;
    const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    const uint TOKEN_QUERY = 0x0008;
    const int TokenUser = 1;
    const int TokenSessionId = 12;

    static readonly HashSet<string> ProtectedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "deskglaze", "explorer", "csrss", "lsass", "wininit", "services", "smss", "winlogon",
        "dwm", "svchost", "sihost", "ctfmon", "conhost", "runtimebroker", "audiodg",
        "fontdrvhost", "ntoskrnl", "system", "idle", "registry", "memory compression",
        "startmenuexperiencehost", "shellexperiencehost", "textinputhost", "werfault",
        "lsaiso", "spoolsv", "taskhostw", "searchhost", "dllhost", "wmiprvse"
    };

    static readonly string[] VirtualNicHints = new string[]
    {
        "vethernet", "wsl", "hyper-v", "vmware", "virtualbox", "vbox", "loopback",
        "tailscale", "zerotier", "wintun", "wireguard", "clash", "mihomo", "sing-box",
        "tap-", "tun", "docker", "bluetooth", "teredo", "isatap", "npcap"
    };

    [DllImport("iphlpapi.dll", SetLastError = true)]
    static extern uint GetExtendedTcpTable(IntPtr pTcpTable, ref int dwOutBufLen, bool sort, int ipVersion, int tblClass, uint reserved);

    [DllImport("iphlpapi.dll", SetLastError = true)]
    static extern uint GetExtendedUdpTable(IntPtr pUdpTable, ref int dwOutBufLen, bool sort, int ipVersion, int tblClass, uint reserved);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr hObject);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetProcessTimes(IntPtr hProcess, out long lpCreationTime, out long lpExitTime, out long lpKernelTime, out long lpUserTime);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool IsProcessCritical(IntPtr hProcess, [MarshalAs(UnmanagedType.Bool)] out bool critical);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool QueryFullProcessImageNameW(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref int lpdwSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool GetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, IntPtr TokenInformation, int TokenInformationLength, out int ReturnLength);

    class ListenEntry
    {
        public int Port;
        public int Pid;
        public string Addr;
    }

    class ProcMeta
    {
        public string FullName;
        public string DisplayName;
        public long StartTicks;
        public bool IdentityVerified;
        public bool SameUser;
        public bool SameSession;
        public bool Critical;
        public bool Protected;
        public bool Killable;
    }

    class IpEntry
    {
        public string Iface;
        public string Ip;
        public int Version;
        public bool HasGateway;
        public bool IsVirtual;
        public bool IsLinkLocal;
    }

    static string JsonEsc(string s)
    {
        if (s == null) return "";
        var sb = new StringBuilder(s.Length + 8);
        foreach (char c in s)
        {
            switch (c)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"': sb.Append("\\\""); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 32) sb.AppendFormat("\\u{0:X4}", (int)c);
                    else sb.Append(c);
                    break;
            }
        }
        return sb.ToString();
    }

    static string Trunc(string s, int maxLen)
    {
        if (string.IsNullOrEmpty(s)) return "";
        s = s.Trim();
        return s.Length > maxLen ? s.Substring(0, maxLen) : s;
    }

    static SecurityIdentifier GetCurrentUserSid()
    {
        using (var id = WindowsIdentity.GetCurrent())
        {
            return id != null ? id.User : null;
        }
    }

    static bool ReadHandleTokenInfo(IntPtr hProc, out SecurityIdentifier sid, out uint sessionId)
    {
        sid = null;
        sessionId = uint.MaxValue;
        IntPtr hTok = IntPtr.Zero;
        if (!OpenProcessToken(hProc, TOKEN_QUERY, out hTok) || hTok == IntPtr.Zero) return false;
        IntPtr bufUser = IntPtr.Zero;
        IntPtr bufSess = IntPtr.Zero;
        try
        {
            int needed = 0;
            GetTokenInformation(hTok, TokenUser, IntPtr.Zero, 0, out needed);
            if (needed > 0)
            {
                bufUser = Marshal.AllocHGlobal(needed);
                if (GetTokenInformation(hTok, TokenUser, bufUser, needed, out needed))
                {
                    IntPtr pSid = Marshal.ReadIntPtr(bufUser);
                    if (pSid != IntPtr.Zero) sid = new SecurityIdentifier(pSid);
                }
            }
            bufSess = Marshal.AllocHGlobal(4);
            int sessLen = 0;
            if (GetTokenInformation(hTok, TokenSessionId, bufSess, 4, out sessLen) && sessLen >= 4)
            {
                sessionId = (uint)Marshal.ReadInt32(bufSess);
            }
            return sid != null && sessionId != uint.MaxValue;
        }
        catch
        {
            return false;
        }
        finally
        {
            if (bufUser != IntPtr.Zero) Marshal.FreeHGlobal(bufUser);
            if (bufSess != IntPtr.Zero) Marshal.FreeHGlobal(bufSess);
            CloseHandle(hTok);
        }
    }

    static string QueryHandleProcessName(IntPtr hProc)
    {
        int cap = 1024;
        for (int attempt = 0; attempt < 3; attempt++)
        {
            var sb = new StringBuilder(cap);
            int size = cap;
            if (QueryFullProcessImageNameW(hProc, 0, sb, ref size))
            {
                string fullPath = sb.ToString(0, size);
                try
                {
                    string baseName = Path.GetFileNameWithoutExtension(fullPath);
                    if (!string.IsNullOrEmpty(baseName)) return baseName;
                }
                catch { }
                return "";
            }
            if (Marshal.GetLastWin32Error() != (int)ERROR_INSUFFICIENT_BUFFER) return "";
            cap *= 2;
        }
        return "";
    }

    static bool CheckCriticalFailClosed(IntPtr hProc)
    {
        try
        {
            bool crit;
            if (!IsProcessCritical(hProc, out crit)) return true;
            return crit;
        }
        catch
        {
            return true;
        }
    }

    static uint ReadTable(bool udp, int ipVersion, IntPtr buf, ref int size)
    {
        return udp
            ? GetExtendedUdpTable(buf, ref size, false, ipVersion, UDP_TABLE_OWNER_PID, 0)
            : GetExtendedTcpTable(buf, ref size, false, ipVersion, TCP_TABLE_OWNER_PID_LISTENER, 0);
    }

    static bool CollectListeners(int ipVersion, List<ListenEntry> list, bool udp = false)
    {
        int size = 0;
        uint first = ReadTable(udp, ipVersion, IntPtr.Zero, ref size);
        if (first == ERROR_NO_DATA) return true;
        if (!udp && ipVersion == AF_INET6 && (first == ERROR_NOT_SUPPORTED || first == ERROR_NOT_FOUND)) return true;
        if (first != 0 && first != ERROR_INSUFFICIENT_BUFFER) return false;
        if (size == 0 && first == 0) return true;

        for (int attempt = 0; attempt < 4; attempt++)
        {
            if (size < 4) return false;
            int capacity = size;
            IntPtr buf = Marshal.AllocHGlobal(capacity);
            try
            {
                uint res = ReadTable(udp, ipVersion, buf, ref size);
                if (res == ERROR_INSUFFICIENT_BUFFER) continue;
                if (res == ERROR_NO_DATA) return true;
                if (res != 0 || size < 4 || size > capacity) return false;

                int count = Marshal.ReadInt32(buf, 0);
                // MIB_{TCP,UDP}{,6}ROW_OWNER_PID. The PID is the final DWORD.
                bool v6 = ipVersion == AF_INET6;
                int rowSize = v6 ? (udp ? 28 : 56) : (udp ? 12 : 24);
                if (count < 0 || 4 + (long)count * rowSize > size) return false;
                byte[] addrBytes = v6 ? new byte[16] : null;
                for (int i = 0; i < count; i++)
                {
                    int row = 4 + i * rowSize;
                    int rawPort = Marshal.ReadInt32(buf, row + (v6 ? 20 : udp ? 4 : 8));
                    int port = ((rawPort & 0xFF) << 8) | ((rawPort >> 8) & 0xFF);
                    int pid = Marshal.ReadInt32(buf, row + rowSize - 4);
                    if (pid <= 0 || port <= 0) continue;
                    string addr;
                    if (v6)
                    {
                        Marshal.Copy(IntPtr.Add(buf, row), addrBytes, 0, 16);
                        // Both IPv6 tables store dwLocalScopeId in network byte order.
                        uint scopeId = (uint)IPAddress.NetworkToHostOrder(Marshal.ReadInt32(buf, row + 16));
                        var ip = new IPAddress(addrBytes);
                        if (ip.IsIPv6LinkLocal && scopeId > 0) ip.ScopeId = scopeId;
                        addr = "[" + ip.ToString() + "]";
                    }
                    else
                    {
                        uint addrVal = (uint)Marshal.ReadInt32(buf, row + (udp ? 0 : 4));
                        addr = new IPAddress(addrVal).ToString();
                    }
                    list.Add(new ListenEntry { Port = port, Pid = pid, Addr = addr });
                }
                return true;
            }
            finally
            {
                Marshal.FreeHGlobal(buf);
            }
        }
        return false;
    }

    static bool EnumListeners(out List<ListenEntry> list)
    {
        list = new List<ListenEntry>();
        bool ok4 = CollectListeners(AF_INET, list);
        bool ok6 = CollectListeners(AF_INET6, list);
        return ok4 && ok6;
    }

    static ProcMeta InspectProcess(int pid, SecurityIdentifier currentSid, uint currentSession, Dictionary<int, string> fallbackNameMap)
    {
        string fullName = "";
        long startTicks = 0;
        bool sameUser = false;
        bool sameSession = false;
        bool critical = true;
        bool identityVerified = false;

        IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (hProc != IntPtr.Zero)
        {
            try
            {
                fullName = QueryHandleProcessName(hProc);
                long c, e, k, u;
                if (GetProcessTimes(hProc, out c, out e, out k, out u)) startTicks = c;
                SecurityIdentifier procSid;
                uint procSess;
                if (ReadHandleTokenInfo(hProc, out procSid, out procSess))
                {
                    sameUser = procSid != null && currentSid != null && procSid.Equals(currentSid);
                    sameSession = procSess == currentSession;
                }
                critical = CheckCriticalFailClosed(hProc);
                identityVerified = !string.IsNullOrEmpty(fullName) && startTicks > 0;
            }
            finally
            {
                CloseHandle(hProc);
            }
        }

        string displayBase = fullName;
        if (string.IsNullOrEmpty(displayBase))
        {
            string fb;
            if (fallbackNameMap.TryGetValue(pid, out fb) && !string.IsNullOrEmpty(fb)) displayBase = fb;
            else displayBase = "PID " + pid;
        }

        bool isProtected = pid <= 4 || ProtectedNames.Contains(displayBase);
        bool killable = identityVerified && !isProtected && sameSession && sameUser && !critical;
        return new ProcMeta
        {
            FullName = fullName,
            DisplayName = Trunc(displayBase, 64),
            StartTicks = startTicks,
            IdentityVerified = identityVerified,
            SameUser = sameUser,
            SameSession = sameSession,
            Critical = critical,
            Protected = isProtected,
            Killable = killable
        };
    }

    public static string ListPorts(string filter, string mode)
    {
        filter = (filter ?? "").Trim();
        bool exactOnly = mode == "ports-exact";
        bool udp = mode == "portu";
        var watched = new HashSet<int>();
        if (mode == "watch")
        {
            foreach (string part in filter.Split(','))
            {
                int port;
                if (int.TryParse(part, out port) && port >= 1 && port <= 65535) watched.Add(port);
                if (watched.Count == 8) break;
            }
            if (watched.Count == 0) return "{\"ok\":true,\"ports\":[]}";
            filter = "";
        }
        if (exactOnly && string.IsNullOrEmpty(filter))
        {
            return "{\"ok\":true,\"ports\":[]}";
        }

        bool isNum = false;
        int exactPort = -1;
        if (!string.IsNullOrEmpty(filter))
        {
            bool allDigits = true;
            for (int i = 0; i < filter.Length; i++)
            {
                if (filter[i] < '0' || filter[i] > '9') { allDigits = false; break; }
            }
            if (allDigits)
            {
                isNum = true;
                int parsed;
                if (!int.TryParse(filter, out parsed) || parsed < 1 || parsed > 65535)
                {
                    return "{\"ok\":true,\"ports\":[]}";
                }
                exactPort = parsed;
            }
        }

        List<ListenEntry> listeners;
        string partial = "";
        if (udp)
        {
            listeners = new List<ListenEntry>();
            bool ok4 = CollectListeners(AF_INET, listeners, true);
            bool ok6 = CollectListeners(AF_INET6, listeners, true);
            if (!ok4 && !ok6) return "{\"ok\":false,\"error\":\"udp_table_failed\"}";
            if (!ok4 || !ok6) partial = ok4 ? "IPv6" : "IPv4";
        }
        else if (!EnumListeners(out listeners))
        {
            return "{\"ok\":false,\"error\":\"tcp_table_failed\"}";
        }

        var fallbackNames = new Dictionary<int, string>();
        foreach (var p in Process.GetProcesses())
        {
            try { fallbackNames[p.Id] = p.ProcessName; } catch { }
            finally { p.Dispose(); }
        }

        var currentSid = GetCurrentUserSid();
        uint currentSession = (uint)Process.GetCurrentProcess().SessionId;
        var metaCache = new Dictionary<int, ProcMeta>();
        var seen = new HashSet<string>();
        var matched = new List<Tuple<int, ListenEntry, ProcMeta>>();

        foreach (var item in listeners)
        {
            if (watched.Count > 0 && !watched.Contains(item.Port)) continue;
            if (exactOnly && item.Pid <= 4) continue;
            if (isNum && item.Port != exactPort &&
                (exactOnly || !item.Port.ToString().StartsWith(filter, StringComparison.Ordinal))) continue;
            string dedup = item.Port + "/" + item.Pid;
            if (udp) dedup += "/" + item.Addr;
            if (!seen.Add(dedup)) continue;

            ProcMeta meta;
            if (!metaCache.TryGetValue(item.Pid, out meta))
            {
                meta = InspectProcess(item.Pid, currentSid, currentSession, fallbackNames);
                metaCache[item.Pid] = meta;
            }

            if (!isNum && !string.IsNullOrEmpty(filter))
            {
                if (exactOnly)
                {
                    // Match the complete, verified image name before truncation for display.
                    string matchTarget = meta.IdentityVerified ? meta.FullName : "";
                    if (string.IsNullOrEmpty(matchTarget) || !matchTarget.Equals(filter, StringComparison.OrdinalIgnoreCase)) continue;
                }
                else
                {
                    string searchName = !string.IsNullOrEmpty(meta.FullName) ? meta.FullName : meta.DisplayName;
                    if (searchName.IndexOf(filter, StringComparison.OrdinalIgnoreCase) < 0) continue;
                }
            }

            int rank = (isNum && item.Port == exactPort) ? 0 : 1;
            matched.Add(Tuple.Create(rank, item, meta));
        }

        matched.Sort((a, b) =>
        {
            int c = a.Item1.CompareTo(b.Item1);
            if (c != 0) return c;
            c = a.Item2.Port.CompareTo(b.Item2.Port);
            if (c != 0) return c;
            return a.Item2.Pid.CompareTo(b.Item2.Pid);
        });

        // A busy port must not crowd other watched ports out of the response.
        int take = watched.Count > 0 ? matched.Count : Math.Min(12, matched.Count);
        int perPort = 0;
        var sb = new StringBuilder();
        string header = "{\"ok\":true,\"partial\":\"" + partial + "\",\"ports\":[";
        sb.Append(header);
        int usedBytes = Encoding.UTF8.GetByteCount(header) + 4;
        int emitted = 0;

        for (int i = 0; i < take; i++)
        {
            var e = matched[i].Item2;
            var m = matched[i].Item3;
            if (i == 0 || e.Port != matched[i - 1].Item2.Port) perPort = 0;
            if (watched.Count > 0 && ++perPort > 4) continue;
            string entry = (emitted > 0 ? "," : "")
                + "{\"port\":" + e.Port
                + ",\"pid\":" + e.Pid
                + ",\"name\":\"" + JsonEsc(m.DisplayName)
                + "\",\"fullName\":\"" + (exactOnly ? JsonEsc(m.FullName) : "")
                + "\",\"addr\":\"" + JsonEsc(e.Addr)
                + "\",\"startTicks\":\"" + (exactOnly ? m.StartTicks : 0)
                + "\",\"killable\":" + (exactOnly && m.Killable ? "true" : "false")
                + ",\"proto\":\"" + (udp ? "UDP" : "TCP") + "\"}";
            int b = Encoding.UTF8.GetByteCount(entry);
            if (usedBytes + b > MAX_UTF8_BYTES) break;
            sb.Append(entry);
            usedBytes += b;
            emitted++;
        }
        sb.Append("]}");
        return sb.ToString();
    }

    public static string SafeKill(string pidStr, string portStr, string ticksStr, string expectedFullName)
    {
        int pid, port;
        long expectedTicks;
        if (!int.TryParse(pidStr, out pid) || pid <= 4)
            return "{\"ok\":false,\"error\":\"invalid_pid\"}";
        if (!int.TryParse(portStr, out port) || port < 1 || port > 65535)
            return "{\"ok\":false,\"error\":\"invalid_port\"}";
        if (!long.TryParse(ticksStr, out expectedTicks) || expectedTicks <= 0)
            return "{\"ok\":false,\"error\":\"invalid_identity\"}";
        if (string.IsNullOrEmpty(expectedFullName))
            return "{\"ok\":false,\"error\":\"invalid_identity\"}";
        if (pid == Process.GetCurrentProcess().Id)
            return "{\"ok\":false,\"error\":\"protected_process\"}";

        // 优先锁定进程句柄，所有身份校验均直接针对该固定句柄执行，消除 PID/名称/会话竞态
        IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE, false, pid);
        if (hProc == IntPtr.Zero)
        {
            try
            {
                using (var p = Process.GetProcessById(pid)) { }
                return "{\"ok\":false,\"error\":\"access_denied\"}";
            }
            catch
            {
                return "{\"ok\":false,\"error\":\"process_not_found\"}";
            }
        }

        try
        {
            long c, e, k, u;
            if (!GetProcessTimes(hProc, out c, out e, out k, out u) || c != expectedTicks)
                return "{\"ok\":false,\"error\":\"pid_reused\"}";

            string actualName = QueryHandleProcessName(hProc);
            if (string.IsNullOrEmpty(actualName) || !actualName.Equals(expectedFullName, StringComparison.OrdinalIgnoreCase))
                return "{\"ok\":false,\"error\":\"identity_mismatch\"}";

            if (ProtectedNames.Contains(actualName))
                return "{\"ok\":false,\"error\":\"protected_process\"}";

            var curSid = GetCurrentUserSid();
            uint curSess = (uint)Process.GetCurrentProcess().SessionId;
            SecurityIdentifier procSid;
            uint procSess;
            if (!ReadHandleTokenInfo(hProc, out procSid, out procSess))
                return "{\"ok\":false,\"error\":\"access_denied\"}";
            if (procSess != curSess)
                return "{\"ok\":false,\"error\":\"wrong_session\"}";
            if (curSid == null || procSid == null || !procSid.Equals(curSid))
                return "{\"ok\":false,\"error\":\"not_current_user\"}";

            if (CheckCriticalFailClosed(hProc))
                return "{\"ok\":false,\"error\":\"critical_process\"}";

            List<ListenEntry> listeners;
            if (!EnumListeners(out listeners))
                return "{\"ok\":false,\"error\":\"tcp_table_failed\"}";
            bool ownsPort = false;
            foreach (var l in listeners)
            {
                if (l.Pid == pid && l.Port == port) { ownsPort = true; break; }
            }
            if (!ownsPort)
                return "{\"ok\":false,\"error\":\"port_not_owned\"}";

            if (!TerminateProcess(hProc, 1))
                return "{\"ok\":false,\"error\":\"kill_failed\"}";

            return "{\"ok\":true,\"pid\":" + pid + ",\"port\":" + port + ",\"name\":\"" + JsonEsc(Trunc(actualName, 64)) + "\"}";
        }
        finally
        {
            CloseHandle(hProc);
        }
    }

    static int NextUnbiased(RandomNumberGenerator rng, int bound)
    {
        if (bound <= 1) return 0;
        int limit = 256 - (256 % bound);
        byte[] b = new byte[1];
        while (true)
        {
            rng.GetBytes(b);
            if (b[0] < limit) return b[0] % bound;
        }
    }

    static string GeneratePassword(RandomNumberGenerator rng, int len, bool withSymbols)
    {
        const string UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
        const string LOWER = "abcdefghijkmnopqrstuvwxyz";
        const string DIGIT = "23456789";
        const string SYM = "!@#$%^&*-_+=";
        string all = withSymbols ? (UPPER + LOWER + DIGIT + SYM) : (UPPER + LOWER + DIGIT);

        char[] chars = new char[len];
        int idx = 0;
        chars[idx++] = UPPER[NextUnbiased(rng, UPPER.Length)];
        chars[idx++] = LOWER[NextUnbiased(rng, LOWER.Length)];
        chars[idx++] = DIGIT[NextUnbiased(rng, DIGIT.Length)];
        if (withSymbols) chars[idx++] = SYM[NextUnbiased(rng, SYM.Length)];
        while (idx < len)
        {
            chars[idx++] = all[NextUnbiased(rng, all.Length)];
        }
        for (int i = len - 1; i > 0; i--)
        {
            int j = NextUnbiased(rng, i + 1);
            char tmp = chars[i];
            chars[i] = chars[j];
            chars[j] = tmp;
        }
        return new string(chars);
    }

    public static string GenerateRandom(string kind, string lenStr)
    {
        using (var rng = RandomNumberGenerator.Create())
        {
            if (string.Equals(kind, "uuid", StringComparison.OrdinalIgnoreCase))
            {
                byte[] b = new byte[16];
                rng.GetBytes(b);
                b[6] = (byte)((b[6] & 0x0F) | 0x40);
                b[8] = (byte)((b[8] & 0x3F) | 0x80);
                string hex = BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
                string uuid = hex.Substring(0, 8) + "-" + hex.Substring(8, 4) + "-" + hex.Substring(12, 4) + "-" + hex.Substring(16, 4) + "-" + hex.Substring(20, 12);
                return "{\"ok\":true,\"uuid\":\"" + uuid + "\"}";
            }
            if (string.Equals(kind, "pwd", StringComparison.OrdinalIgnoreCase))
            {
                int len;
                if (!int.TryParse(lenStr, out len) || len < 8 || len > 64)
                    return "{\"ok\":false,\"error\":\"invalid_len\"}";
                string strong = GeneratePassword(rng, len, true);
                string alnum = GeneratePassword(rng, len, false);
                return "{\"ok\":true,\"strong\":\"" + JsonEsc(strong) + "\",\"alnum\":\"" + JsonEsc(alnum) + "\"}";
            }
            return "{\"ok\":false,\"error\":\"invalid_kind\"}";
        }
    }

    static bool IsVirtualAdapter(string name, string desc, NetworkInterfaceType type)
    {
        if (type == NetworkInterfaceType.Tunnel) return true;
        string combined = ((name ?? "") + " " + (desc ?? "")).ToLowerInvariant();
        foreach (string h in VirtualNicHints)
        {
            if (combined.Contains(h)) return true;
        }
        return false;
    }

    public static string ListIps(string familyMode)
    {
        string mode = (familyMode ?? "all").ToLowerInvariant();
        var items = new List<IpEntry>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up) continue;
            if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;

            IPInterfaceProperties props;
            try { props = ni.GetIPProperties(); } catch { continue; }

            bool hasGateway = props.GatewayAddresses != null && props.GatewayAddresses.Count > 0;
            bool isVirt = IsVirtualAdapter(ni.Name, ni.Description, ni.NetworkInterfaceType);
            string iface = Trunc(ni.Name, 64);

            foreach (var ua in props.UnicastAddresses)
            {
                var addr = ua.Address;
                if (addr.AddressFamily == AddressFamily.InterNetwork)
                {
                    if (mode == "v6") continue;
                    string ip = addr.ToString();
                    if (ip.StartsWith("169.254.", StringComparison.Ordinal) || ip.StartsWith("127.", StringComparison.Ordinal)) continue;
                    if (!seen.Add(iface + "|" + ip)) continue;
                    items.Add(new IpEntry { Iface = iface, Ip = ip, Version = 4, HasGateway = hasGateway, IsVirtual = isVirt, IsLinkLocal = false });
                }
                else if (addr.AddressFamily == AddressFamily.InterNetworkV6)
                {
                    if (mode == "v4") continue;
                    if (IPAddress.IsLoopback(addr)) continue;
                    string ip = addr.ToString();
                    bool linkLocal = addr.IsIPv6LinkLocal;
                    if (!seen.Add(iface + "|" + ip)) continue;
                    items.Add(new IpEntry { Iface = iface, Ip = ip, Version = 6, HasGateway = hasGateway, IsVirtual = isVirt, IsLinkLocal = linkLocal });
                }
            }
        }

        items.Sort((a, b) =>
        {
            int c = b.HasGateway.CompareTo(a.HasGateway);
            if (c != 0) return c;
            c = a.IsVirtual.CompareTo(b.IsVirtual);
            if (c != 0) return c;
            c = a.IsLinkLocal.CompareTo(b.IsLinkLocal);
            if (c != 0) return c;
            c = a.Version.CompareTo(b.Version);
            if (c != 0) return c;
            return string.Compare(a.Iface, b.Iface, StringComparison.OrdinalIgnoreCase);
        });

        int total = items.Count;
        int take = Math.Min(24, total);
        var sb = new StringBuilder();
        string header = "{\"ok\":true,\"total\":" + total + ",\"ips\":[";
        sb.Append(header);
        int usedBytes = Encoding.UTF8.GetByteCount(header) + 4;
        int emitted = 0;

        for (int i = 0; i < take; i++)
        {
            var x = items[i];
            string entry = (emitted > 0 ? "," : "")
                + "{\"iface\":\"" + JsonEsc(x.Iface)
                + "\",\"ip\":\"" + JsonEsc(x.Ip)
                + "\",\"v\":" + x.Version + "}";
            int b = Encoding.UTF8.GetByteCount(entry);
            if (usedBytes + b > MAX_UTF8_BYTES) break;
            sb.Append(entry);
            usedBytes += b;
            emitted++;
        }
        sb.Append("]}");
        return sb.ToString();
    }
}
'@

function Decode-Arg([string]$s) {
    if ([string]::IsNullOrEmpty($s)) { return '' }
    if ($s.StartsWith('b64:')) {
        $b = $s.Substring(4).Replace('-', '+').Replace('_', '/')
        switch ($b.Length % 4) {
            2 { $b += '==' }
            3 { $b += '=' }
            1 { return '' }
        }
        try {
            return [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b))
        } catch {
            return ''
        }
    }
    return $s
}

try {
    if ($Cmd -eq 'copy') {
        $value = Decode-Arg $Arg1
        if (-not $value -or $value.Length -gt 512) { throw 'invalid_copy' }
        try {
            Set-Clipboard -Value $value -ErrorAction Stop
            '{"ok":true}'
        } catch {
            '{"ok":false,"error":"copy_failed"}'
        }
        return
    }
    if (-not ('DeskGlazeDevCtl' -as [type])) {
        Add-Type -TypeDefinition $code -Language CSharp
    }

    $a1 = Decode-Arg $Arg1
    $a2 = Decode-Arg $Arg2
    $a3 = Decode-Arg $Arg3
    $a4 = Decode-Arg $Arg4

    switch ($Cmd.ToLowerInvariant()) {
        { $_ -in 'ports', 'ports-exact', 'portu', 'watch' } {
            [DeskGlazeDevCtl]::ListPorts($a1, $_)
        }
        'kill' {
            [DeskGlazeDevCtl]::SafeKill($a1, $a2, $a3, $a4)
        }
        'rand' {
            [DeskGlazeDevCtl]::GenerateRandom($a1, $a2)
        }
        'ip' {
            [DeskGlazeDevCtl]::ListIps($a1)
        }
        default {
            '{"ok":false,"error":"usage"}'
        }
    }
} catch {
    '{"ok":false,"error":"helper_unavailable"}'
}
