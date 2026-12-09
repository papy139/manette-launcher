use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr::null_mut;

#[link(name = "advapi32")]
unsafe extern "system" {
    fn GetNamedSecurityInfoW(
        name: *const u16,
        kind: i32,
        info: u32,
        owner: *mut *mut u8,
        group: *mut *mut u8,
        dacl: *mut *mut u8,
        sacl: *mut *mut u8,
        sd: *mut *mut u8,
    ) -> u32;
    fn ConvertSidToStringSidW(sid: *mut u8, out: *mut *mut u16) -> i32;
    fn LookupAccountSidW(
        system: *const u16,
        sid: *mut u8,
        name: *mut u16,
        name_len: *mut u32,
        domain: *mut u16,
        domain_len: *mut u32,
        usage: *mut i32,
    ) -> i32;
    fn OpenProcessToken(process: isize, access: u32, token: *mut isize) -> i32;
    fn GetTokenInformation(token: isize, class: i32, info: *mut u8, len: u32, ret: *mut u32) -> i32;
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetCurrentProcess() -> isize;
    fn CloseHandle(handle: isize) -> i32;
    fn LocalFree(mem: *mut u8) -> *mut u8;
}

fn sid_string(sid: *mut u8) -> Option<String> {
    if sid.is_null() {
        return None;
    }
    let mut out: *mut u16 = null_mut();
    if unsafe { ConvertSidToStringSidW(sid, &mut out) } == 0 || out.is_null() {
        return None;
    }
    let len = (0..).take_while(|&i| unsafe { *out.add(i) } != 0).count();
    let s = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(out, len) });
    unsafe { LocalFree(out.cast()) };
    Some(s)
}

fn me() -> Option<&'static str> {
    static ME: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    ME.get_or_init(|| {
        let mut token = 0;
        if unsafe { OpenProcessToken(GetCurrentProcess(), 8, &mut token) } == 0 {
            return None;
        }
        let mut buf = vec![0u64; 64];
        let mut got = 0;
        let ok = unsafe { GetTokenInformation(token, 1, buf.as_mut_ptr().cast(), (buf.len() * 8) as u32, &mut got) };
        unsafe { CloseHandle(token) };
        (ok != 0).then(|| sid_string(buf[0] as *mut u8)).flatten()
    })
    .as_deref()
}

fn trusted(sid: &str) -> bool {
    me() == Some(sid) || matches!(sid, "S-1-5-18" | "S-1-5-19" | "S-1-5-20" | "S-1-5-32-544") || sid.starts_with("S-1-5-80-")
}

fn account_exists(sid: *mut u8) -> bool {
    let (mut name, mut domain) = ([0u16; 256], [0u16; 256]);
    let (mut name_len, mut domain_len, mut usage) = (256u32, 256u32, 0i32);
    unsafe {
        LookupAccountSidW(std::ptr::null(), sid, name.as_mut_ptr(), &mut name_len, domain.as_mut_ptr(), &mut domain_len, &mut usage) != 0
    }
}

pub fn owned_by_other(path: &Path) -> bool {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let (mut owner, mut sd) = (null_mut(), null_mut());
    if unsafe { GetNamedSecurityInfoW(wide.as_ptr(), 1, 1, &mut owner, null_mut(), null_mut(), null_mut(), &mut sd) } != 0 {
        return true;
    }
    let other = sid_string(owner).is_some_and(|s| !trusted(&s) && account_exists(owner));
    unsafe { LocalFree(sd) };
    other
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn own_and_system_files_are_trusted() {
        assert!(me().is_some_and(|s| s.starts_with("S-1-5-")));
        let f = std::env::temp_dir().join("ml_owner_test.exe");
        std::fs::write(&f, b"x").unwrap();
        assert!(!owned_by_other(&f));
        assert!(!owned_by_other(Path::new(r"C:\Windows\explorer.exe")));
        assert!(owned_by_other(Path::new(r"C:\nope\missing.exe")));
        assert!(!trusted("S-1-5-21-1-2-3-1001"));
        assert!(trusted("S-1-5-32-544"));
    }
}
