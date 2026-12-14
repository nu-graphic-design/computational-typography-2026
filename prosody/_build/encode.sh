#!/bin/bash
# Converts the Cavalry renders into web video for the specimen.
# Usage: encode.sh <PROJECT2/motion folder> <web-specimen/media folder> [round2 demo mp4]
# Every file is tagged BT.709 so browsers show the background as exactly #FFF96A, the page yellow.
set -e
M="$1"; O="$2"; DEMO="$3"; Y=0xFFF96A
TAG="-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv"
TO709="scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
# yellow-backed copy of a transparent clip, mixed in RGB so the yellow stays exact
flat() { # in out WxH
  ffmpeg -y -v error -f lavfi -i "color=c=$Y:s=$3:r=30" -i "$1" -filter_complex \
    "[0]format=gbrp[bg];[1:v]scale=$3:in_color_matrix=bt709,format=gbrap[fg];[bg][fg]overlay=shortest=1:format=gbrp,$TO709" \
    -map "1:a?" -c:v libx264 -crf 22 -preset slow $TAG -movflags +faststart -c:a aac -b:a 128k "$2"
}
still() { # in out seconds  (jpg poster, decoded with the right matrix)
  ffmpeg -y -v error -ss "$3" -i "$1" -frames:v 1 -vf "scale=in_color_matrix=bt709:in_range=tv,format=rgb24" -q:v 3 "$2"
}
# 1. hero: poster beats (ProRes 4444 + alpha) -> VP9 alpha WebM, plus a yellow-backed MP4 for Safari
ffmpeg -y -v error -i "$M/prosody-poster-beats/renders/prosody-poster-beats-alpha.mov" -vf "format=yuva420p" -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 32 -auto-alt-ref 0 -row-mt 1 -deadline good -cpu-used 2 $TAG -c:a libopus -b:a 128k "$O/poster-beats.webm"
flat "$M/prosody-poster-beats/renders/prosody-poster-beats-alpha.mov" "$O/poster-beats.mp4" 1134x1472
# 2. wave phrase (transparent, silent loop)
ffmpeg -y -v error -i "$M/wave-phrase/renders/wave-phrase-loop-alpha.mov" -vf "scale=1440:810,format=yuva420p" -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 36 -auto-alt-ref 0 -row-mt 1 -deadline good -cpu-used 3 $TAG -an "$O/wave-phrase.webm"
flat "$M/wave-phrase/renders/wave-phrase-loop-alpha.mov" "$O/wave-phrase.mp4" 1440x810
# 3. opaque clips with their music (the sources are already BT.709)
ffmpeg -y -v error -i "$M/nutcracker-equalizer/renders/nutcracker-equaliser-preview.mp4" -vf "scale=960:720" -c:v libx264 -crf 25 -preset slow $TAG -movflags +faststart -c:a aac -b:a 128k "$O/nutcracker-equaliser.mp4"
ffmpeg -y -v error -i "$M/frog-and-toad/renders/frog-and-toad-spring.mp4" -vf "scale=1280:720" -c:v libx264 -crf 24 -preset slow $TAG -movflags +faststart -c:a aac -b:a 128k "$O/frog-and-toad-spring.mp4"
ffmpeg -y -v error -i "$M/prosody-jazz/renders/prosody-free-jazz.mp4" -vf "scale=1280:720" -c:v libx264 -crf 27 -preset slow $TAG -movflags +faststart -c:a aac -b:a 128k "$O/prosody-free-jazz.mp4"
# 4. the voice type demo in the player box (its source is untagged BT.601)
if [ -n "$DEMO" ]; then
  ffmpeg -y -v error -i "$DEMO" -vf "scale=in_color_matrix=bt601:out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -crf 22 -preset slow $TAG -movflags +faststart -an "$O/voice-type-demo.mp4"
fi
still "$O/nutcracker-equaliser.mp4" "$O/nutcracker-equaliser.jpg" 6
still "$O/frog-and-toad-spring.mp4" "$O/frog-and-toad-spring.jpg" 6
still "$O/prosody-free-jazz.mp4" "$O/prosody-free-jazz.jpg" 6
ls -la "$O"; echo DONE
