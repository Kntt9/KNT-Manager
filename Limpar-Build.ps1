param([switch]$Confirmar)
$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath "$PSScriptRoot\src-tauri\Cargo.toml" -PathType Leaf)) {throw 'Projeto nao encontrado.'}
$folder = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'src-tauri\target'))
function Test-KntRealDirectory([string]$Path) {
    $entry=Get-Item -Force -LiteralPath $Path
    if (!$entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw "Caminho invalido: $Path"}
}
function Get-KntCacheSize([string]$Path) {
    Test-KntRealDirectory $Path
    $total=[long]0
    foreach ($item in ([IO.DirectoryInfo]::new($Path)).EnumerateFileSystemInfos()) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw "Link encontrado: $($item.FullName)"}
        if ($item.Attributes -band [IO.FileAttributes]::Directory) {$total+=Get-KntCacheSize $item.FullName}
        else {$total+=$item.Length}
    }
    return $total
}
Test-KntRealDirectory $PSScriptRoot
Test-KntRealDirectory "$PSScriptRoot\src-tauri"
if (!(Test-Path -LiteralPath $folder)) {Write-Host 'Sem cache.';exit 0}
Test-KntRealDirectory $folder
$targets=@()
$total=[long]0
foreach ($platform in @('', 'x86_64-pc-windows-msvc')) {
    $parent=if ($platform) {Join-Path $folder $platform} else {$folder}
    if (!(Test-Path -LiteralPath $parent)) {continue}
    Test-KntRealDirectory $parent
    foreach ($profile in @('debug','release')) {
        $base=Join-Path $parent $profile
        if (!(Test-Path -LiteralPath $base)) {continue}
        Test-KntRealDirectory $base
        foreach ($name in @('.fingerprint','build','deps','incremental','examples')) {
            $candidate=[IO.Path]::GetFullPath((Join-Path $base $name))
            if (!(Test-Path -LiteralPath $candidate)) {continue}
            if (!$candidate.StartsWith(($folder+'\'),[StringComparison]::OrdinalIgnoreCase)) {throw 'Fora do projeto.'}
            $size=Get-KntCacheSize $candidate
            $total+=$size
            $targets+=$candidate
            Write-Host ('{0,9:N1} MB  {1}' -f ($size/1MB),$candidate)
        }
    }
}
Write-Host ('Cache de compilacao: {0:N2} GB. O proximo build pode demorar mais.' -f ($total/1GB))
if (!$Confirmar -or !$targets.Count) {exit 0}
if ((Read-Host 'Digite LIMPAR para remover somente o cache listado') -cne 'LIMPAR') {exit 0}
if (Get-Process -Name cargo,rustc -ErrorAction SilentlyContinue) {throw 'Aguarde o fim da compilacao.'}
foreach($target in $targets) {
    $actual=(Resolve-Path -LiteralPath $target).ProviderPath
    if ($actual -ne $target -or !$actual.StartsWith(($folder+'\'),[StringComparison]::OrdinalIgnoreCase)) {throw 'Caminho inesperado.'}
    Test-KntRealDirectory $actual
    Remove-Item -LiteralPath $actual -Recurse -Force
}
Write-Host 'Limpeza concluida. Dist, dados e executaveis finais preservados.'
