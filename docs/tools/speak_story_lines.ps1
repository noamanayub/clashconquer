# Speaks every line of the opening story with Windows' own voices, for render_story_audio.py. Keep the words the same as the captions in apps/client/src/game/intro/voices.ts.
#   powershell -ExecutionPolicy Bypass -File docs/tools/speak_story_lines.ps1 <folder for the wav files>
param($out)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]
$as = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $type) { $t = $as.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(); $t.Result }
$syn = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$all = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices
$lines = @(
 @('lahore','George','-14%','-6%','Lahore, <break time="220ms"/> Pakistan. <break time="450ms"/> An ordinary evening.'),
 @('street','George','-10%','-6%','Milk. <break time="200ms"/> Bread. <break time="250ms"/> One message from home: <break time="150ms"/> come back soon.'),
 @('blackout','Mark','-2%','+4%','The power''s gone. <break time="250ms"/> Again?'),
 @('redsky','Mark','-4%','+6%','What''s happening, <break time="60ms"/> to the sky?'),
 @('window','George','-14%','-7%','A window opened, <break time="200ms"/> where the stars should be.'),
 @('found','Zira','-12%','-10%','Player one. <break time="350ms"/> Found.'),
 @('taken','Mark','+18%','+22%','No! <break time="80ms"/> No! Let me go!'),
 @('wake','Mark','-16%','-2%','Where. <break time="300ms"/> Where am I?'),
 @('roar','David','-6%','-14%','Aah dumb boo! <break time="200ms"/> Aah dumb boo! <break time="300ms"/> I smell, a human!'),
 @('eyes','Mark','-10%','0%','Who''s there?'),
 @('chase','Mark','+20%','+16%','Don''t look back. Don''t look back!'),
 @('cliff','Mark','+12%','+14%','No way out!'),
 @('plan','Mark','-6%','-4%','Too heavy. <break time="350ms"/> It won''t be able to stop.'),
 @('charge','Mark','+12%','+16%','Come on, then!'),
 @('quiet','George','-15%','-7%','You let the cliff <break time="120ms"/> do the fighting.'),
 @('morning','George','-14%','-7%','Morning came. <break time="350ms"/> Home did not.'),
 @('ruin','Mark','-2%','-3%','A house. <break time="350ms"/> Or what''s left of one.'),
 @('gate','Mark','-6%','+3%','People. <break time="300ms"/> Real people.'),
 @('door','Mark','-4%','+6%','Hello? <break time="500ms"/> Is anyone home?'),
 @('pick','George','-12%','-6%','Clothes, folded and waiting. <break time="250ms"/> Just your size.'),
 @('change','George','-12%','-6%','Behind the screen, <break time="120ms"/> you left the last of Lahore.'),
 @('sword','George','-13%','-7%','And a sword. <break time="250ms"/> Only wood, <break time="100ms"/> but yours.'),
 @('market','George','-12%','-5%','Past the hill: <break time="200ms"/> smoke, <break time="100ms"/> bread, <break time="100ms"/> voices.'),
 @('ready','Mark','-6%','-3%','All right. <break time="350ms"/> Let''s go.'),
 @('title','George','-14%','-7%','Your story <break time="80ms"/> starts here.'),
 @('effort','Mark','+30%','+20%','Hah!'),
 @('crowd1','George','0%','0%','I told you yesterday the price of the blue one was different but if you take two of them we can talk about it my friend'),
 @('crowd2','Hazel','+5%','+4%','No no that is far too much for this cloth, look at the edge here, my sister bought the same one last week for half'),
 @('crowd3','David','0%','0%','Two cups of tea for the table outside and one more without sugar, and tell him to bring the bread when it is ready'),
 @('crowd4','Susan','+4%','+3%','We should go home before it gets dark, your mother is waiting and we still need to buy the vegetables for tomorrow')
)
# the same lines for a hero who is a woman; Susan takes her time, so she is asked to hurry a little
$lines += $lines | ? { $_[1] -eq 'Mark' } | % { ,@("$($_[0])-w", 'Susan', ('{0:+0;-0}%' -f ([int]$_[2].Trim('%') + 18)), $_[3], $_[4]) }
foreach ($l in $lines) {
  $syn.Voice = $all | ? { $_.DisplayName -like "*$($l[1])*" } | select -First 1
  $ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$($syn.Voice.Language)'><prosody rate='$($l[2])' pitch='$($l[3])'>$($l[4])</prosody></speak>"
  $st = Wait-Op ($syn.SynthesizeSsmlToStreamAsync($ssml)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $rd = New-Object Windows.Storage.Streams.DataReader($st.GetInputStreamAt(0)); [void](Wait-Op ($rd.LoadAsync([uint32]$st.Size)) ([uint32]))
  $b = New-Object byte[] $st.Size; $rd.ReadBytes($b); [IO.File]::WriteAllBytes("$out\$($l[0]).wav", $b)
}
