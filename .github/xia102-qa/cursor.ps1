param([int]$X,[int]$Y,[switch]$Move)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class XIA102Cursor {
  [StructLayout(LayoutKind.Sequential)] public struct Point {public int X; public int Y;}
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point point);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
}
"@
[XIA102Cursor]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
if ($Move) {
  if (-not [XIA102Cursor]::SetCursorPos($X,$Y)) { throw 'SetCursorPos failed' }
}
$point=[XIA102Cursor+Point]::new()
if (-not [XIA102Cursor]::GetCursorPos([ref]$point)) { throw 'GetCursorPos failed' }
@{x=$point.X;y=$point.Y} | ConvertTo-Json -Compress
