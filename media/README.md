# media

Put your game's cover image here, and a short preview video if you like.

- Cover image: JPEG, PNG or WebP, up to 2 MB after cropping. Cards show it at 16:9 and crop the middle, so a 16:9 image (for example 1280×720) fits best.
- Preview video: MP4 or WebM, up to 5 MB (about 10 seconds of 720p). H.264 MP4 plays in most browsers. It plays muted on your game's card, so put the best moment first.

Your first deploy uses the files directly in this folder (not in subfolders): the first image and the first video by name become your cover and preview. Any file name works. Later deploys pick a file only when it has changed since your last deploy; otherwise the current cover and preview stay. You can always pick another file on the deploy page. Commit these files normally, not with Git LFS.

This folder is outside the served folder (`game/`), so its files are not deployed with the game and don't count toward its size. Images and sounds the game itself uses go in `game/`, not here.
