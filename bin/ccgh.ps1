# PowerShell runs no file without an extension: it opens a window that asks which program to use,
# and answers 0. A .cmd would do, but cmd reads the arguments again and runs what follows a `|`.

# PowerShell leaves this alone when it finds no bun, and would then answer 0.
$global:LASTEXITCODE = 127
& bun "$PSScriptRoot/ccgh" @args
exit $LASTEXITCODE
