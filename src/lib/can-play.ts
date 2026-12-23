/* Whether this browser can really play our videos.

   They are MP4 files with H.264 pictures and AAC sound, which is what phones
   and the social platforms use. Some browsers do not carry the decoders for
   those and borrow the system's, and on a Linux laptop there may be none to
   borrow: the picture stays black, or plays without a sound.

   Asking politely does not work. `canPlayType` answers "probably" in Firefox
   whether or not the decoder is there. So this tries, once per visit, with
   two files of a few kilobytes: one frame of picture, and a fifth of a second
   of sound that is decoded and never heard. When the answer is no, the
   pipeline makes a copy in a format every browser carries.

   Any doubt counts as yes. A slow connection must not send someone with a
   perfectly good browser to the slower road. */

const PICTURE = "/media/test-picture.mp4";
const SOUND = "/media/test-sound.m4a";
const PATIENCE_MS = 6000;

let answer: Promise<boolean> | null = null;

export function playsMp4(): Promise<boolean> {
  answer ??= look().catch(() => true);
  return answer;
}

async function look(): Promise<boolean> {
  const video = document.createElement("video");
  // Safari, on every Apple device. The decoders are part of the system, and
  // an iPhone will not load a video nobody has pressed, so there is nothing
  // to learn by trying.
  if ("webkitSetPresentationMode" in video) return true;
  // Nothing to switch to, so nothing to find out.
  if (!video.canPlayType('video/webm; codecs="vp9, opus"')) return true;

  const [picture, sound] = await Promise.all([showsPicture(video), decodesSound()]);
  return picture && sound;
}

const unlessSlow = (work: Promise<boolean>) =>
  Promise.race([
    work,
    new Promise<boolean>((resolve) => setTimeout(() => resolve(true), PATIENCE_MS)),
  ]);

function showsPicture(video: HTMLVideoElement): Promise<boolean> {
  const tried = new Promise<boolean>((resolve) => {
    video.muted = true;
    video.preload = "auto";
    video.onloadeddata = () => resolve(video.videoWidth > 0);
    video.onerror = () => {
      // 2 is the network, which says nothing about the browser.
      resolve(video.error?.code === MediaError.MEDIA_ERR_NETWORK);
    };
    video.src = PICTURE;
    video.load();
  });
  return unlessSlow(tried).finally(() => {
    video.onloadeddata = null;
    video.onerror = null;
    video.removeAttribute("src");
    video.load();
  });
}

function decodesSound(): Promise<boolean> {
  const tried = async () => {
    const res = await fetch(SOUND);
    if (!res.ok) return true;
    const bytes = await res.arrayBuffer();
    // Outside the try: a browser without this cannot be asked, so it is a yes.
    const listener = new OfflineAudioContext(2, 1, 48000);
    try {
      await listener.decodeAudioData(bytes);
      return true;
    } catch {
      return false;
    }
  };
  return unlessSlow(tried().catch(() => true));
}
