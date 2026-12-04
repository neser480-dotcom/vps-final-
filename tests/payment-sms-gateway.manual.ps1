# Manual Payment SMS Gateway smoke test (Windows PowerShell 5.1+)
# Sends clearly synthetic SMS records to the local/dev inbox only.
# It never creates a payment transaction or changes a customer balance.

[CmdletBinding()]
param(
    [string]$BaseUrl = "http://127.0.0.1:3000"
)

$ErrorActionPreference = "Stop"
$BaseUrl = $BaseUrl.TrimEnd("/")
$secureToken = Read-Host "Paste PAYMENT_SMS_GATEWAY_TOKEN" -AsSecureString
$tokenPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPtr)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPtr)
}

if ([string]::IsNullOrWhiteSpace($token) -or $token.Length -lt 32) {
    throw "Token must be at least 32 characters."
}

$headers = @{ Authorization = "Bearer $token" }
$deviceId = "LOCAL-MANUAL-TEST"
$stamp = [guid]::NewGuid().ToString("N").Substring(0, 8).ToUpperInvariant()

function Send-TestSms {
    param(
        [string]$Name,
        [string]$Sender,
        [string]$Message,
        [int]$ExpectedStatus
    )

    $payload = @{
        device_id = $deviceId
        sender = $Sender
        message = $Message
        received_at = (Get-Date).ToUniversalTime().ToString("o")
    } | ConvertTo-Json

    try {
        $response = Invoke-RestMethod -Uri "$BaseUrl/api/payment-gateway/sms/inbox" -Method Post -Headers $headers -ContentType "application/json" -Body $payload
        $status = 202
        $detail = ($response | ConvertTo-Json -Compress -Depth 8)
    }
    catch {
        $status = 0
        $detail = $_.Exception.Message
        if ($_.Exception.Response) {
            try { $status = [int]$_.Exception.Response.StatusCode } catch {}
            try {
                $reader = New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())
                $detail = $reader.ReadToEnd()
                $reader.Dispose()
            } catch {}
        }
    }

    if ($status -ne $ExpectedStatus) {
        Write-Host "[FAIL] $Name expected HTTP $ExpectedStatus, got $status. $detail" -ForegroundColor Red
        return $false
    }

    Write-Host "[PASS] $Name (HTTP $status)" -ForegroundColor Green
    if ($ExpectedStatus -eq 202) { Write-Host "       $detail" }
    return $true
}

Write-Host ""
Write-Host "Sending synthetic payment SMS to $BaseUrl" -ForegroundColor Cyan
Write-Host "These records are test evidence only; they do not represent real payments."
Write-Host ""

$allPassed = $true
$bkashMessage = "Payment received Tk 500.00. TrxID BK" + $stamp + "TEST01"
$nagadMessage = "Nagad payment received BDT 250.00. Transaction ID NG" + $stamp + "TEST01"
$rocketMessage = "DBBL Rocket received Tk 99.50. TXNID RK" + $stamp + "TEST01"

$allPassed = (Send-TestSms -Name "bKash synthetic payment accepted" -Sender "bKash" -Message $bkashMessage -ExpectedStatus 202) -and $allPassed
$allPassed = (Send-TestSms -Name "Nagad synthetic payment accepted" -Sender "Nagad" -Message $nagadMessage -ExpectedStatus 202) -and $allPassed
$allPassed = (Send-TestSms -Name "Rocket synthetic payment accepted" -Sender "Rocket" -Message $rocketMessage -ExpectedStatus 202) -and $allPassed
$allPassed = (Send-TestSms -Name "OTP/authentication SMS rejected" -Sender "bKash" -Message "Your bKash OTP is 123456" -ExpectedStatus 422) -and $allPassed

# Re-send exactly the same payload identity to exercise the idempotency path.
$duplicatePayload = @{
    device_id = $deviceId
    sender = "bKash"
    message = $bkashMessage
    received_at = (Get-Date).ToUniversalTime().ToString("o")
} | ConvertTo-Json
try {
    $duplicateResponse = Invoke-RestMethod -Uri "$BaseUrl/api/payment-gateway/sms/inbox" -Method Post -Headers $headers -ContentType "application/json" -Body $duplicatePayload
    if ($duplicateResponse.success -eq $true) {
        Write-Host "[PASS] Duplicate SMS request handled (HTTP 202)" -ForegroundColor Green
    } else {
        Write-Host "[FAIL] Duplicate SMS request returned an unexpected response." -ForegroundColor Red
        $allPassed = $false
    }
}
catch {
    Write-Host "[FAIL] Duplicate SMS request failed: $($_.Exception.Message)" -ForegroundColor Red
    $allPassed = $false
}

Write-Host ""
Write-Host "Open Super Admin > Payment Review > SMS Inbox and select Pending / All."
Write-Host "Inbox API: $BaseUrl/api/payment-gateway/sms/list?filter=all"
Write-Host "Expected: 3 synthetic payment records; OTP rejected with HTTP 422."
Write-Host "No customer payment, balance, or subscription is created or updated."
if (-not $allPassed) {
    throw "One or more manual gateway smoke tests failed."
}
Write-Host "All manual smoke-test requests completed successfully." -ForegroundColor Green
