Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices;
[ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellItemImageFactory { [PreserveSig] int GetImage(Sz size, int flags, out IntPtr phbm); }
[StructLayout(LayoutKind.Sequential)] public struct Sz { public int cx, cy; }
[StructLayout(LayoutKind.Sequential)] public struct BM { public int type, w, h, stride; public short planes, bpp; public IntPtr bits; }
public static class Ico {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string p, IntPtr b, ref Guid g, out IShellItemImageFactory f);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int n, out BM bm);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  public static string Get(string path) {
    Guid g = typeof(IShellItemImageFactory).GUID; IShellItemImageFactory f;
    if (SHCreateItemFromParsingName(path, IntPtr.Zero, ref g, out f) != 0) return "";
    IntPtr h; if (f.GetImage(new Sz { cx = 256, cy = 256 }, 4, out h) != 0) return "";
    BM bm; GetObject(h, Marshal.SizeOf(typeof(BM)), out bm);
    using (var src = new Bitmap(bm.w, bm.h, bm.stride, PixelFormat.Format32bppPArgb, bm.bits))
    using (var png = new Bitmap(src)) using (var ms = new MemoryStream()) {
      DeleteObject(h);
      png.RotateFlip(RotateFlipType.RotateNoneFlipY);
      png.Save(ms, ImageFormat.Png);
      return Convert.ToBase64String(ms.ToArray());
    }
  }
}
'@
[Ico]::Get($env:ML_EXE)
