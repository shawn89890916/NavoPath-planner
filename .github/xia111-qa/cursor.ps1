param([int]$X, [int]$Y)
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class CursorPosition {
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int x, int y);
}
"@
if (-not [CursorPosition]::SetCursorPos($X, $Y)) { throw "Unable to move the cursor in the isolated runner" }
