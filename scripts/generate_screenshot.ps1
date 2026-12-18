param(
    [string]$OutPath = (Join-Path $PSScriptRoot "..\screenshots\amo-screenshot-1.png")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$W = 1280
$H = 800

$rootDir = Split-Path -Parent $PSScriptRoot
$outFull = [System.IO.Path]::GetFullPath($OutPath)
$outDir = Split-Path -Parent $outFull
if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

function New-Color([int]$r, [int]$g, [int]$b, [int]$a = 255) {
    return [System.Drawing.Color]::FromArgb($a, $r, $g, $b)
}

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    if ($r -le 0) {
        $path.AddRectangle([System.Drawing.RectangleF]::new($x, $y, $w, $h))
        return $path
    }
    $d = [Math]::Min($r * 2, [Math]::Min($w, $h))
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Fill-RoundedRect($g, $brush, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-RoundedPath $x $y $w $h $r
    try { $g.FillPath($brush, $p) } finally { $p.Dispose() }
}

function Draw-RoundedRect($g, $pen, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-RoundedPath $x $y $w $h $r
    try { $g.DrawPath($pen, $p) } finally { $p.Dispose() }
}

function Draw-Shadow($g, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r, [int]$layers = 14, [int]$maxAlpha = 28) {
    for ($i = $layers; $i -ge 1; $i--) {
        $spread = $i * 1.6
        $alpha = [int](($maxAlpha * ($layers - $i + 1)) / $layers * 0.45)
        $brush = New-Object System.Drawing.SolidBrush (New-Color 15 23 42 $alpha)
        try {
            Fill-RoundedRect $g $brush ($x - $spread * 0.6) ($y + $spread * 0.45) ($w + $spread * 1.2) ($h + $spread * 0.9) ($r + $spread * 0.4)
        } finally {
            $brush.Dispose()
        }
    }
}

$bmp = New-Object System.Drawing.Bitmap $W, $H, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

# 1. Soft gradient backdrop
$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    [System.Drawing.PointF]::new(0, 0),
    [System.Drawing.PointF]::new($W, $H),
    (New-Color 226 234 248),
    (New-Color 206 220 242)
)
$g.FillRectangle($bgBrush, 0, 0, $W, $H)
$bgBrush.Dispose()

# Subtle decorative circles on backdrop
$circleBrush1 = New-Object System.Drawing.SolidBrush (New-Color 37 99 235 16)
$g.FillEllipse($circleBrush1, -120, -140, 520, 520)
$circleBrush1.Dispose()
$circleBrush2 = New-Object System.Drawing.SolidBrush (New-Color 245 158 11 18)
$g.FillEllipse($circleBrush2, 920, 440, 480, 480)
$circleBrush2.Dispose()

# Fonts
$fontFamily = "Segoe UI"
$fTitleLg = New-Object System.Drawing.Font $fontFamily, 15.5, ([System.Drawing.FontStyle]::Bold)
$fTitleMd = New-Object System.Drawing.Font $fontFamily, 12.5, ([System.Drawing.FontStyle]::Bold)
$fBodyBold = New-Object System.Drawing.Font $fontFamily, 11.5, ([System.Drawing.FontStyle]::Bold)
$fBody = New-Object System.Drawing.Font $fontFamily, 11.5, ([System.Drawing.FontStyle]::Regular)
$fSmall = New-Object System.Drawing.Font $fontFamily, 10.0, ([System.Drawing.FontStyle]::Regular)
$fSmallBold = New-Object System.Drawing.Font $fontFamily, 9.8, ([System.Drawing.FontStyle]::Bold)
$fTiny = New-Object System.Drawing.Font $fontFamily, 9.0, ([System.Drawing.FontStyle]::Regular)
$fPageH1 = New-Object System.Drawing.Font $fontFamily, 21, ([System.Drawing.FontStyle]::Bold)
$fPageBody = New-Object System.Drawing.Font $fontFamily, 11.5, ([System.Drawing.FontStyle]::Regular)

$sfClip = [System.Drawing.StringFormat]::GenericDefault.Clone()
$sfClip.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter
$sfClip.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap

$sfCenter = New-Object System.Drawing.StringFormat
$sfCenter.Alignment = [System.Drawing.StringAlignment]::Center
$sfCenter.LineAlignment = [System.Drawing.StringAlignment]::Center

# 2. Firefox Browser Window Frame
$winX = 48; $winY = 38; $winW = 1184; $winH = 724
Draw-Shadow $g $winX $winY $winW $winH 14 14 36

$winBg = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
Fill-RoundedRect $g $winBg $winX $winY $winW $winH 14
$winBg.Dispose()

$winBorder = New-Object System.Drawing.Pen (New-Color 180 194 214), 1.2
Draw-RoundedRect $g $winBorder $winX $winY $winW $winH 14
$winBorder.Dispose()

# Clip browser frame contents
$winPath = New-RoundedPath $winX $winY $winW $winH 14
$g.SetClip($winPath)

# Tab Strip Background
$tabStripBg = New-Object System.Drawing.SolidBrush (New-Color 235 239 245)
$g.FillRectangle($tabStripBg, $winX, $winY, $winW, 46)
$tabStripBg.Dispose()

# Window control dots (left)
$dotColors = @((New-Color 239 68 68 180), (New-Color 245 158 11 180), (New-Color 34 197 94 180))
for ($i = 0; $i -lt 3; $i++) {
    $db = New-Object System.Drawing.SolidBrush $dotColors[$i]
    $g.FillEllipse($db, $winX + 18 + $i * 18, $winY + 17, 11, 11)
    $db.Dispose()
}

# Browser tabs
$tabs = @(
    @{ Title = "Docs — API v3"; Active = $false; Color = (New-Color 99 102 241) },
    @{ Title = "Release Checklist · GitHub"; Active = $true; Color = (New-Color 15 23 42) },
    @{ Title = "Grafana - Prod Metrics"; Active = $false; Color = (New-Color 249 115 22) },
    @{ Title = "Engineering Standup"; Active = $false; Color = (New-Color 16 185 129) },
    @{ Title = "Sprint Board - Jira"; Active = $false; Color = (New-Color 37 99 235) }
)

$tabX = $winX + 86
foreach ($t in $tabs) {
    $tw = if ($t.Active) { 210 } else { 172 }
    if ($t.Active) {
        $tb = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
        Fill-RoundedRect $g $tb $tabX ($winY + 7) $tw 39 8
        $tb.Dispose()
    }
    # mini favicon dot
    $fb = New-Object System.Drawing.SolidBrush $t.Color
    Fill-RoundedRect $g $fb ($tabX + 12) ($winY + 19) 13 13 3
    $fb.Dispose()

    $textColor = if ($t.Active) { New-Color 15 23 42 } else { New-Color 71 85 105 }
    $textFont = if ($t.Active) { $fSmallBold } else { $fSmall }
    $textBrush = New-Object System.Drawing.SolidBrush $textColor
    $rect = [System.Drawing.RectangleF]::new($tabX + 31, $winY + 16, $tw - 42, 22)
    $g.DrawString($t.Title, $textFont, $textBrush, $rect, $sfClip)
    $textBrush.Dispose()

    $tabX += $tw + 4
}

# Navbar
$navY = $winY + 46
$navBg = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
$g.FillRectangle($navBg, $winX, $navY, $winW, 48)
$navBg.Dispose()

$navLine = New-Object System.Drawing.Pen (New-Color 226 232 240), 1
$g.DrawLine($navLine, $winX, $navY + 48, $winX + $winW, $navY + 48)
$navLine.Dispose()

# Back/Forward/Reload arrows
$navTextBrush = New-Object System.Drawing.SolidBrush (New-Color 100 116 139)
$g.DrawString("←   →   ↻", $fTitleMd, $navTextBrush, $winX + 18, $navY + 13)
$navTextBrush.Dispose()

# Address bar
$urlX = $winX + 122; $urlW = 846
$urlBg = New-Object System.Drawing.SolidBrush (New-Color 241 245 249)
Fill-RoundedRect $g $urlBg $urlX ($navY + 8) $urlW 32 8
$urlBg.Dispose()

$urlTextBrush = New-Object System.Drawing.SolidBrush (New-Color 51 65 85)
# Drawn padlock icon
$lockPen = New-Object System.Drawing.Pen (New-Color 100 116 139), 1.4
$g.DrawArc($lockPen, $urlX + 15, $navY + 15, 7, 7, 180, 180)
$lockBody = New-Object System.Drawing.SolidBrush (New-Color 100 116 139)
Fill-RoundedRect $g $lockBody ($urlX + 13.5) ($navY + 19) 10 8 2
$lockPen.Dispose()
$lockBody.Dispose()
$g.DrawString("github.com/acme/web-app/issues/418", $fBody, $urlTextBrush, $urlX + 32, $navY + 14)
$urlTextBrush.Dispose()

# Extension toolbar icon area (top-right of navbar)
$iconBtnX = $winX + $winW - 148
$iconBtnY = $navY + 6

# Active highlight pill around toolbar icon
$hlBrush = New-Object System.Drawing.SolidBrush (New-Color 219 234 254)
Fill-RoundedRect $g $hlBrush ($iconBtnX - 4) $iconBtnY 38 36 8
$hlBrush.Dispose()

# Load real extension icon
$iconPath = Join-Path $rootDir "icons\icon-48.png"
$extIcon = [System.Drawing.Image]::FromFile($iconPath)
$g.DrawImage($extIcon, $iconBtnX + 2, $iconBtnY + 5, 26, 26)
$extIcon.Dispose()

# Blue badge "4" on toolbar icon
$badgeBg = New-Object System.Drawing.SolidBrush (New-Color 37 99 235)
Fill-RoundedRect $g $badgeBg ($iconBtnX + 18) ($iconBtnY + 2) 18 15 4
$badgeBg.Dispose()
$whiteBrush = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
$g.DrawString("4", $fTiny, $whiteBrush, [System.Drawing.RectangleF]::new($iconBtnX + 18, $iconBtnY + 2, 18, 15), $sfCenter)

# Clean toolbar icons to the right (extensions grid + hamburger menu)
$mutedIconBrush = New-Object System.Drawing.SolidBrush (New-Color 100 116 139)
$mutedPen = New-Object System.Drawing.Pen (New-Color 100 116 139), 1.8
$gx = $iconBtnX + 48; $gy = $navY + 16
Fill-RoundedRect $g $mutedIconBrush $gx $gy 6 6 1.5
Fill-RoundedRect $g $mutedIconBrush ($gx + 8) $gy 6 6 1.5
Fill-RoundedRect $g $mutedIconBrush $gx ($gy + 8) 6 6 1.5
Fill-RoundedRect $g $mutedIconBrush ($gx + 8) ($gy + 8) 6 6 1.5
$mx = $iconBtnX + 80; $my = $navY + 17
$g.DrawLine($mutedPen, $mx, $my, $mx + 16, $my)
$g.DrawLine($mutedPen, $mx, $my + 6, $mx + 16, $my + 6)
$g.DrawLine($mutedPen, $mx, $my + 12, $mx + 16, $my + 12)
$mutedPen.Dispose()
$mutedIconBrush.Dispose()

# Page content area (soft mock GitHub issue / release page on left so popup stands out)
$pageY = $navY + 49
$pageBg = New-Object System.Drawing.SolidBrush (New-Color 248 250 252)
$g.FillRectangle($pageBg, $winX, $pageY, $winW, $winH - ($pageY - $winY))
$pageBg.Dispose()

$cardBg = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
$cardBorder = New-Object System.Drawing.Pen (New-Color 226 232 240), 1
Fill-RoundedRect $g $cardBg ($winX + 44) ($pageY + 34) 640 530 10
Draw-RoundedRect $g $cardBorder ($winX + 44) ($pageY + 34) 640 530 10

$darkText = New-Object System.Drawing.SolidBrush (New-Color 15 23 42)
$mutedText = New-Object System.Drawing.SolidBrush (New-Color 100 116 139)

$g.DrawString("Release Checklist · v2.4.0", $fPageH1, $darkText, $winX + 76, $pageY + 62)
$g.DrawString("acme/web-app · Open issue #418 · 18 tabs open across 2 windows", $fPageBody, $mutedText, $winX + 78, $pageY + 102)

# Subtle skeleton lines representing page content
$skelBrush = New-Object System.Drawing.SolidBrush (New-Color 241 245 249)
$skelCheckBrush = New-Object System.Drawing.SolidBrush (New-Color 219 234 254)
for ($row = 0; $row -lt 6; $row++) {
    $ry = $pageY + 158 + $row * 56
    Fill-RoundedRect $g $skelCheckBrush ($winX + 78) $ry 20 20 5
    Fill-RoundedRect $g $skelBrush ($winX + 112) ($ry + 2) (420 - ($row % 3) * 70) 15 5
    Fill-RoundedRect $g $skelBrush ($winX + 112) ($ry + 24) (260 + ($row % 2) * 90) 11 4
}
$skelBrush.Dispose()
$skelCheckBrush.Dispose()

# Left callout caption badge explaining the workflow cleanly
$calloutBg = New-Object System.Drawing.SolidBrush (New-Color 239 246 255)
$calloutBorder = New-Object System.Drawing.Pen (New-Color 191 219 254), 1.2
Fill-RoundedRect $g $calloutBg ($winX + 44) ($pageY + 516) 640 66 10
Draw-RoundedRect $g $calloutBorder ($winX + 44) ($pageY + 516) 640 66 10
$accentTextBrush = New-Object System.Drawing.SolidBrush (New-Color 30 64 175)
$g.DrawString("Bookmarks for your live Firefox tabs", $fBodyBold, $accentTextBrush, $winX + 66, $pageY + 528)
$g.DrawString("Group by tags, preserve Multi-Account Containers, and jump across windows.", $fSmall, $mutedText, $winX + 66, $pageY + 551)
$calloutBg.Dispose()
$calloutBorder.Dispose()

$cardBg.Dispose()
$cardBorder.Dispose()

$g.ResetClip()

# 3. Tab Bookmarks Popup Menu (scaled cleanly at ~1.22x for high legibility)
$popW = 476
$popX = $iconBtnX - $popW + 96
$popY = $navY + 46
$popH = 594

# Popup shadow
Draw-Shadow $g $popX $popY $popW $popH 12 16 48

$popBg = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
Fill-RoundedRect $g $popBg $popX $popY $popW $popH 12
$popBg.Dispose()

$popBorder = New-Object System.Drawing.Pen (New-Color 203 213 225), 1.2
Draw-RoundedRect $g $popBorder $popX $popY $popW $popH 12
$popBorder.Dispose()

$popPath = New-RoundedPath $popX $popY $popW $popH 12
$g.SetClip($popPath)

$linePen = New-Object System.Drawing.Pen (New-Color 226 232 240), 1

# Popup Header (h = 48)
$curY = $popY
$logoImg = [System.Drawing.Image]::FromFile($iconPath)
$g.DrawImage($logoImg, $popX + 16, $curY + 12, 24, 24)
$logoImg.Dispose()

$g.DrawString("Tab Bookmarks", $fTitleMd, $darkText, $popX + 48, $curY + 13)

# Summary pill "4 tabs · 2 wins"
$pillBg = New-Object System.Drawing.SolidBrush (New-Color 248 250 252)
$pillBorder = New-Object System.Drawing.Pen (New-Color 226 232 240), 1
Fill-RoundedRect $g $pillBg ($popX + 186) ($curY + 13) 104 22 11
Draw-RoundedRect $g $pillBorder ($popX + 186) ($curY + 13) 104 22 11
$g.DrawString("5 tabs · 2 wins", $fTiny, $mutedText, [System.Drawing.RectangleF]::new($popX + 186, $curY + 13, 104, 22), $sfCenter)
$pillBg.Dispose()
$pillBorder.Dispose()

# Gear icon right
$g.DrawString("⚙", $fTitleMd, $mutedText, $popX + $popW - 34, $curY + 12)
$curY += 48
$g.DrawLine($linePen, $popX, $curY, $popX + $popW, $curY)

# Current Tab Bar (h = 56)
$subtleBg = New-Object System.Drawing.SolidBrush (New-Color 248 250 252)
$g.FillRectangle($subtleBg, $popX, $curY, $popW, 56)

# GitHub dark favicon
$ghBrush = New-Object System.Drawing.SolidBrush (New-Color 15 23 42)
Fill-RoundedRect $g $ghBrush ($popX + 16) ($curY + 18) 20 20 5
$ghBrush.Dispose()
$g.DrawString("G", $fSmallBold, $whiteBrush, [System.Drawing.RectangleF]::new($popX + 16, $curY + 18, 20, 20), $sfCenter)

$g.DrawString("Release Checklist · GitHub", $fBodyBold, $darkText, $popX + 46, $curY + 10)
$g.DrawString("github.com/acme/web-app/issues/418", $fSmall, $mutedText, $popX + 46, $curY + 29)

# "+ Remember" primary button
$btnBrush = New-Object System.Drawing.SolidBrush (New-Color 37 99 235)
Fill-RoundedRect $g $btnBrush ($popX + $popW - 118) ($curY + 12) 102 32 7
$btnBrush.Dispose()
$g.DrawString("+ Remember", $fSmallBold, $whiteBrush, [System.Drawing.RectangleF]::new($popX + $popW - 118, $curY + 12, 102, 32), $sfCenter)

$curY += 56
$g.DrawLine($linePen, $popX, $curY, $popX + $popW, $curY)

# Search Input Bar (h = 54)
$searchBg = New-Object System.Drawing.SolidBrush (New-Color 248 250 252)
$searchBorder = New-Object System.Drawing.Pen (New-Color 59 130 246), 1.4
Fill-RoundedRect $g $searchBg ($popX + 14) ($curY + 10) ($popW - 28) 34 7
Draw-RoundedRect $g $searchBorder ($popX + 14) ($curY + 10) ($popW - 28) 34 7
$searchBg.Dispose()
$searchBorder.Dispose()

# Drawn magnifying glass icon
$magPen = New-Object System.Drawing.Pen (New-Color 100 116 139), 1.6
$g.DrawEllipse($magPen, $popX + 25, $curY + 20, 10, 10)
$g.DrawLine($magPen, $popX + 33.5, $curY + 28.5, $popX + 37.5, $curY + 32.5)
$magPen.Dispose()
$g.DrawString("Search remembered & open tabs…", $fBody, $mutedText, $popX + 44, $curY + 16)

$curY += 54
$g.DrawLine($linePen, $popX, $curY, $popX + $popW, $curY)

# View Mode Tabs (h = 44)
$g.FillRectangle($subtleBg, $popX, $curY, $popW, 44)
$tabActiveBg = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
$tabActiveBorder = New-Object System.Drawing.Pen (New-Color 203 213 225), 1
Fill-RoundedRect $g $tabActiveBg ($popX + 14) ($curY + 7) 218 30 7
Draw-RoundedRect $g $tabActiveBorder ($popX + 14) ($curY + 7) 218 30 7
$tabActiveBg.Dispose()
$tabActiveBorder.Dispose()

$g.DrawString("Remembered (5)", $fSmallBold, $darkText, [System.Drawing.RectangleF]::new($popX + 14, $curY + 7, 218, 30), $sfCenter)
$g.DrawString("All open tabs (18)", $fSmallBold, $mutedText, [System.Drawing.RectangleF]::new($popX + 242, $curY + 7, 218, 30), $sfCenter)

$curY += 44
$g.DrawLine($linePen, $popX, $curY, $popX + $popW, $curY)

# Tag Filter Bar (h = 36)
$tagBarBg = New-Object System.Drawing.SolidBrush (New-Color 255 255 255)
$g.FillRectangle($tagBarBg, $popX, $curY, $popW, 36)
$tagBarBg.Dispose()

$tagFilters = @(
    @{ Text = "All (5)"; Active = $true },
    @{ Text = "#Work (3)"; Active = $false },
    @{ Text = "#Dev (2)"; Active = $false },
    @{ Text = "#Ops (1)"; Active = $false }
)
$tfX = $popX + 14
foreach ($tf in $tagFilters) {
    $tfSize = $g.MeasureString($tf.Text, $fTiny)
    $tfW = [Math]::Ceiling($tfSize.Width) + 14
    $tfBgColor = if ($tf.Active) { New-Color 219 234 254 } else { New-Color 248 250 252 }
    $tfBorderColor = if ($tf.Active) { New-Color 37 99 235 } else { New-Color 226 232 240 }
    $tfFgColor = if ($tf.Active) { New-Color 30 64 175 } else { New-Color 100 116 139 }
    $tfBg = New-Object System.Drawing.SolidBrush $tfBgColor
    $tfBorder = New-Object System.Drawing.Pen $tfBorderColor, 1
    $tfFg = New-Object System.Drawing.SolidBrush $tfFgColor
    Fill-RoundedRect $g $tfBg $tfX ($curY + 7) $tfW 22 11
    Draw-RoundedRect $g $tfBorder $tfX ($curY + 7) $tfW 22 11
    $g.DrawString($tf.Text, $fTiny, $tfFg, [System.Drawing.RectangleF]::new($tfX, $curY + 7, $tfW, 22), $sfCenter)
    $tfBg.Dispose(); $tfBorder.Dispose(); $tfFg.Dispose()
    $tfX += $tfW + 6
}

$curY += 36
$g.DrawLine($linePen, $popX, $curY, $popX + $popW, $curY)

# Remembered Tab Rows (5 rows x 62px)
$rows = @(
    @{
        Title = "Prod Metrics — Grafana"
        Url = "grafana.internal/d/prod"
        Badge = "This window"
        BadgeBg = (New-Color 204 251 241)
        BadgeFg = (New-Color 15 118 110)
        Container = "Work"
        ContainerColor = (New-Color 55 173 255)
        Tags = @("Ops")
        FavBg = (New-Color 249 115 22)
        FavChar = "G"
        Selected = $true
        Audible = $false
    },
    @{
        Title = "PR #418: OAuth Token Refresh"
        Url = "github.com/acme/api/pull/418"
        Badge = "Window 2"
        BadgeBg = (New-Color 241 245 249)
        BadgeFg = (New-Color 71 85 105)
        Container = "Work"
        ContainerColor = (New-Color 55 173 255)
        Tags = @("Work", "Dev")
        FavBg = (New-Color 30 41 59)
        FavChar = "P"
        Selected = $false
        Audible = $false
    },
    @{
        Title = "Engineering Standup Call"
        Url = "meet.company.internal/sync"
        Badge = "Window 2"
        BadgeBg = (New-Color 241 245 249)
        BadgeFg = (New-Color 71 85 105)
        Container = $null
        ContainerColor = $null
        Tags = @("Work")
        FavBg = (New-Color 16 185 129)
        FavChar = "M"
        Selected = $false
        Audible = $true
    },
    @{
        Title = "API Docs — v3 Endpoints"
        Url = "docs.acme.dev/reference/v3"
        Badge = "This window"
        BadgeBg = (New-Color 204 251 241)
        BadgeFg = (New-Color 15 118 110)
        Container = "Personal"
        ContainerColor = (New-Color 81 205 0)
        Tags = @("Dev")
        FavBg = (New-Color 99 102 241)
        FavChar = "D"
        Selected = $false
        Audible = $false
    },
    @{
        Title = "Q4 Incident Runbook"
        Url = "notion.so/acme/runbook"
        Badge = "Closed · Reopen"
        BadgeBg = (New-Color 254 243 199)
        BadgeFg = (New-Color 146 64 14)
        Container = "Work"
        ContainerColor = (New-Color 55 173 255)
        Tags = @("Work")
        FavBg = (New-Color 100 116 139)
        FavChar = "N"
        Selected = $false
        Audible = $false
        Closed = $true
    }
)

$rowH = 62
foreach ($r in $rows) {
    if ($r.Selected) {
        $selBg = New-Object System.Drawing.SolidBrush (New-Color 239 246 255)
        $g.FillRectangle($selBg, $popX, $curY, $popW, $rowH)
        $selBg.Dispose()

        $accentBar = New-Object System.Drawing.SolidBrush (New-Color 37 99 235)
        $g.FillRectangle($accentBar, $popX, $curY, 4, $rowH)
        $accentBar.Dispose()
    }

    $alpha = if ($r.Closed) { 175 } else { 255 }

    # Favicon badge
    $fBrush = New-Object System.Drawing.SolidBrush $r.FavBg
    Fill-RoundedRect $g $fBrush ($popX + 16) ($curY + 20) 22 22 5
    $fBrush.Dispose()
    $g.DrawString($r.FavChar, $fSmallBold, $whiteBrush, [System.Drawing.RectangleF]::new($popX + 16, $curY + 20, 22, 22), $sfCenter)

    # Title
    $tBrush = New-Object System.Drawing.SolidBrush (New-Color 15 23 42 $alpha)
    $tFont = if ($r.Selected) { $fBodyBold } else { $fBody }
    $titleRightPad = if ($r.Selected) { 132 } else { 70 }
    $g.DrawString($r.Title, $tFont, $tBrush, [System.Drawing.RectangleF]::new($popX + 48, $curY + 9, $popW - $titleRightPad, 22), $sfClip)
    $tBrush.Dispose()

    # Window badge pill
    $bSize = $g.MeasureString($r.Badge, $fTiny)
    $bW = [Math]::Ceiling($bSize.Width) + 12
    $bBrush = New-Object System.Drawing.SolidBrush $r.BadgeBg
    Fill-RoundedRect $g $bBrush ($popX + 48) ($curY + 34) $bW 20 5
    $bBrush.Dispose()

    $bfBrush = New-Object System.Drawing.SolidBrush $r.BadgeFg
    $g.DrawString($r.Badge, $fTiny, $bfBrush, [System.Drawing.RectangleF]::new($popX + 48, $curY + 34, $bW, 20), $sfCenter)
    $bfBrush.Dispose()

    $metaX = $popX + 48 + $bW + 6

    # Multi-Account Container pill
    if ($r.Container) {
        $cSize = $g.MeasureString($r.Container, $fTiny)
        $cW = [Math]::Ceiling($cSize.Width) + 20
        $cBg = New-Object System.Drawing.SolidBrush (New-Color 248 250 252)
        $cBorder = New-Object System.Drawing.Pen (New-Color 226 232 240), 1
        Fill-RoundedRect $g $cBg $metaX ($curY + 34) $cW 20 5
        Draw-RoundedRect $g $cBorder $metaX ($curY + 34) $cW 20 5
        $cBg.Dispose(); $cBorder.Dispose()

        $dotBrush = New-Object System.Drawing.SolidBrush $r.ContainerColor
        $g.FillEllipse($dotBrush, $metaX + 6, $curY + 40, 8, 8)
        $dotBrush.Dispose()

        $cTextBrush = New-Object System.Drawing.SolidBrush (New-Color 15 23 42 $alpha)
        $g.DrawString($r.Container, $fTiny, $cTextBrush, [System.Drawing.RectangleF]::new($metaX + 14, $curY + 34, $cW - 16, 20), $sfCenter)
        $cTextBrush.Dispose()

        $metaX += $cW + 6
    }

    # Tag pills
    if ($r.Tags) {
        foreach ($tag in $r.Tags) {
            $tagLabel = "#$tag"
            $tgSize = $g.MeasureString($tagLabel, $fTiny)
            $tgW = [Math]::Ceiling($tgSize.Width) + 10
            $tgBg = New-Object System.Drawing.SolidBrush (New-Color 248 250 252)
            $tgBorder = New-Object System.Drawing.Pen (New-Color 226 232 240), 1
            $tgFg = New-Object System.Drawing.SolidBrush (New-Color 30 64 175)
            Fill-RoundedRect $g $tgBg $metaX ($curY + 34) $tgW 20 5
            Draw-RoundedRect $g $tgBorder $metaX ($curY + 34) $tgW 20 5
            $g.DrawString($tagLabel, $fTiny, $tgFg, [System.Drawing.RectangleF]::new($metaX, $curY + 34, $tgW, 20), $sfCenter)
            $tgBg.Dispose(); $tgBorder.Dispose(); $tgFg.Dispose()
            $metaX += $tgW + 5
        }
    }

    if ($r.Audible) {
        # Drawn speaker icon
        $spkBrush = New-Object System.Drawing.SolidBrush (New-Color 37 99 235)
        $spkPts = [System.Drawing.PointF[]]@(
            [System.Drawing.PointF]::new($metaX, $curY + 41),
            [System.Drawing.PointF]::new($metaX + 4, $curY + 41),
            [System.Drawing.PointF]::new($metaX + 8, $curY + 38),
            [System.Drawing.PointF]::new($metaX + 8, $curY + 50),
            [System.Drawing.PointF]::new($metaX + 4, $curY + 47),
            [System.Drawing.PointF]::new($metaX, $curY + 47)
        )
        $g.FillPolygon($spkBrush, $spkPts)
        $spkBrush.Dispose()
        $wavePen = New-Object System.Drawing.Pen (New-Color 37 99 235), 1.3
        $g.DrawArc($wavePen, $metaX + 7, $curY + 40.5, 5, 7, -60, 120)
        $g.DrawArc($wavePen, $metaX + 9, $curY + 38.5, 6, 11, -60, 120)
        $wavePen.Dispose()
        $metaX += 20
    }

    $maxUrlW = $popX + $popW - $metaX - 16
    if ($maxUrlW -gt 48) {
        $uBrush = New-Object System.Drawing.SolidBrush (New-Color 100 116 139 $alpha)
        $g.DrawString($r.Url, $fSmall, $uBrush, [System.Drawing.RectangleF]::new($metaX, $curY + 34, $maxUrlW, 20), $sfClip)
        $uBrush.Dispose()
    }

    if ($r.Selected) {
        # Hover action icons on selected row
        $g.DrawString("#   ✎   ×", $fBody, $mutedText, $popX + $popW - 78, $curY + 12)
    }

    $curY += $rowH
}

# Footer (bottom of popup)
$footerY = $popY + $popH - 36
$g.DrawLine($linePen, $popX, $footerY, $popX + $popW, $footerY)
$g.FillRectangle($subtleBg, $popX, $footerY + 1, $popW, 35)
$g.DrawString("Enter: switch tab      ↑↓: navigate      Alt+Shift+M: remember", $fTiny, $mutedText, [System.Drawing.RectangleF]::new($popX + 12, $footerY + 1, $popW - 24, 34), $sfCenter)

$g.ResetClip()

# Cleanup shared objects
$subtleBg.Dispose()
$whiteBrush.Dispose()
$darkText.Dispose()
$mutedText.Dispose()
$accentTextBrush.Dispose()
$linePen.Dispose()
$winPath.Dispose()
$popPath.Dispose()

$fTitleLg.Dispose(); $fTitleMd.Dispose(); $fBodyBold.Dispose(); $fBody.Dispose()
$fSmall.Dispose(); $fSmallBold.Dispose(); $fTiny.Dispose(); $fPageH1.Dispose(); $fPageBody.Dispose()

$bmp.Save($outFull, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()

Write-Output "Saved screenshot to $outFull ($W x $H)"
