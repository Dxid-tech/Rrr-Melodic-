import React from 'react';
import type { AudioStreamSpecs } from '../lib/audioEngine';
import { extractYouTubeId } from '../lib/importers';
import type { Track } from '../types';

export function isPlatformPlaceholderCodec(raw?: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return true;
  return /^(youtube|youtube music|yt|ytmusic|melodic|spotify|soundcloud|deezer|yandex|vk|audio|http stream|audio stream|stream|live)$/.test(
    s
  );
}

export function formatSampleRateHz(hz: number): string {
  const khz = hz / 1000;
  return `${khz % 1 === 0 ? khz.toFixed(0) : khz.toFixed(1)} kHz`;
}

export function isVideoFormatToken(raw?: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return false;
  return /^(video|video\/.+|avc1.*|vp0?9.*|vp8.*|av01.*|h\.?264|h\.?265|hevc|hev1.*|hvc1.*|theora)$/.test(
    s
  );
}

const CONTAINER_FORMAT_RE = /^(webm|weba|m4a|mp4|mp3|mpeg|flac|ogg|oga|wav|wave|aac|aiff|aif|dsf|dff|mka|mkv|asf|wma|caf|opus)$/i;

export function inferContainerFormat(track: Track, audioSpecs?: AudioStreamSpecs, codecHint?: string): string {
  const rawMime = `${audioSpecs?.mimeType || ''} ${track.mime || ''}`.toLowerCase();
  const rawFile = `${track.fileName || ''} ${track.relativePath || ''} ${track.src || ''}`.toLowerCase();
  const rawCodec = `${codecHint || ''} ${audioSpecs?.codec || ''} ${track.codec || ''}`.toUpperCase();

  if (rawMime.includes('audio/webm') || rawMime.includes('video/webm') || /\.web[am](\?|$)/i.test(rawFile)) {
    return 'WebM';
  }
  if (rawMime.includes('audio/mp4') || rawMime.includes('mp4a') || /\.m4a(\?|$)/i.test(rawFile) || /\bM4A\b/.test(rawCodec)) {
    return 'M4A';
  }
  if (rawMime.includes('audio/flac') || rawMime.includes('x-flac') || /\.flac(\?|$)/i.test(rawFile) || /\bFLAC\b/.test(rawCodec)) {
    return 'FLAC';
  }
  if (rawMime.includes('alac') || /\bALAC\b/.test(rawCodec)) {
    return 'M4A · ALAC';
  }
  if (rawMime.includes('audio/mpeg') || rawMime.includes('audio/mp3') || /\.mp3(\?|$)/i.test(rawFile) || /\bMP3\b/.test(rawCodec)) {
    return 'MP3';
  }
  if (rawMime.includes('audio/ogg') || rawMime.includes('application/ogg') || /\.ogg(\?|$)|\.opus(\?|$)/i.test(rawFile) || /\bOGG\b|\bVORBIS\b/.test(rawCodec)) {
    return /\.opus(\?|$)/i.test(rawFile) ? 'Opus' : 'OGG';
  }
  if (rawMime.includes('audio/wav') || rawMime.includes('x-wav') || /\.wav(\?|$)/i.test(rawFile) || /\bWAV\b|\bPCM\b/.test(rawCodec)) {
    return 'WAV';
  }
  if (rawMime.includes('audio/aac') || /\.aac(\?|$)/i.test(rawFile)) {
    return 'AAC';
  }
  if (rawMime.includes('aiff') || /\.aiff?(\?|$)/i.test(rawFile) || /\bAIFF\b/.test(rawCodec)) {
    return 'AIFF';
  }
  if (/\.dsf(\?|$)/i.test(rawFile) || /\bDSF\b/.test(rawCodec)) {
    return 'DSF';
  }
  if (/\.dff(\?|$)/i.test(rawFile) || /\bDFF\b/.test(rawCodec)) {
    return 'DFF';
  }
  if (/\.mka(\?|$)|\.mkv(\?|$)/i.test(rawFile) || rawMime.includes('matroska') || /\bMKA\b/.test(rawCodec)) {
    return 'MKA';
  }
  if (/\.wma(\?|$)/i.test(rawFile) || rawMime.includes('ms-wma') || /\bWMA\b/.test(rawCodec)) {
    return 'WMA';
  }
  if (/\bOPUS\b/.test(rawCodec)) return 'WebM';
  if (/\bHE-AAC\b|\bAAC\b/.test(rawCodec)) return 'M4A';

  const yt = track.youtubeId || extractYouTubeId(track.src || '');
  if (yt) return 'WebM';
  if (track.platform === 'radio') return 'MP3 / AAC';
  return 'PCM';
}

export function resolveFallbackCodec(track: Track, audioSpecs?: AudioStreamSpecs): string {
  if (
    audioSpecs?.codec &&
    !isPlatformPlaceholderCodec(audioSpecs.codec) &&
    !isVideoFormatToken(audioSpecs.codec)
  ) {
    return audioSpecs.codec;
  }
  if (
    track.codec &&
    !isPlatformPlaceholderCodec(track.codec) &&
    !isVideoFormatToken(track.codec)
  ) {
    return track.codec;
  }
  const s = `${audioSpecs?.mimeType || ''} ${track.mime || ''} ${track.fileName || ''} ${track.src || ''}`.toLowerCase();
  if (s.includes('flac')) return 'FLAC';
  if (s.includes('alac')) return 'ALAC';
  if (s.includes('dsd') || s.includes('.dsf') || s.includes('.dff')) return 'DSD';
  if (s.includes('opus') || s.includes('audio/webm') || s.includes('.weba')) return 'Opus';
  if (s.includes('mp4a.40.5') || s.includes('aacp')) return 'HE-AAC';
  if (s.includes('audio/aac') || /\.aac(\?|$)/i.test(s)) return 'AAC';
  if (s.includes('audio/mp4') || s.includes('mp4a') || s.includes('aac') || s.includes('.m4a')) {
    return 'AAC · M4A';
  }
  if (s.includes('mpeg') || s.includes('.mp3')) return 'MP3';
  if (s.includes('ogg') || s.includes('vorbis')) return 'Vorbis · OGG';
  if (s.includes('wav') || s.includes('pcm')) return 'PCM · WAV';
  if (s.includes('aiff')) return 'AIFF';
  const yt = track.youtubeId || extractYouTubeId(track.src || '');
  if (yt) return 'Opus';
  return track.platform === 'radio' ? 'MP3' : 'PCM';
}

export interface ParsedCodecSpecs {
  codecName: string;
  containerFormat: string;
  bitrateLabel: string | null;
  sampleRateLabel: string | null;
  bitDepthLabel: string | null;
  bitsBitrateLabel: string | null;
  fileSizeLabel: string | null;
  tier: 'HI-RES' | 'LOSSLESS' | 'HQ' | null;
  rawParts: string[];
}

export function parseCodecCharacteristics(
  rawCodec: string,
  track: Track,
  durationSec: number,
  audioSpecs?: AudioStreamSpecs
): ParsedCodecSpecs {
  const cleaned = isPlatformPlaceholderCodec(rawCodec)
    ? resolveFallbackCodec(track, audioSpecs)
    : String(rawCodec || '').trim();
  const tokens = cleaned
    .split(/[·|/]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  let bitrateLabel: string | null =
    audioSpecs?.bitrateKbps && audioSpecs.bitrateKbps > 0
      ? `${Math.round(audioSpecs.bitrateKbps)} kbps`
      : null;
  let sampleRateLabel: string | null =
    audioSpecs?.sampleRateHz && audioSpecs.sampleRateHz >= 8000
      ? formatSampleRateHz(audioSpecs.sampleRateHz)
      : null;
  let bitDepthLabel: string | null =
    audioSpecs?.bitDepth && audioSpecs.bitDepth > 0
      ? `${audioSpecs.bitDepth}-bit`
      : null;
  const nameTokens: string[] = [];
  let tokenContainer: string | null = null;

  for (const tok of tokens) {
    if (/\b\d+(?:\.\d+)?\s*kbps\b/i.test(tok)) {
      if (!bitrateLabel) {
        const m = tok.match(/(\d+(?:\.\d+)?)\s*kbps/i);
        bitrateLabel = m ? `${Math.round(Number(m[1]))} kbps` : tok;
      }
      continue;
    }
    if (/\b\d+(?:\.\d+)?\s*k?hz\b/i.test(tok)) {
      if (!sampleRateLabel) {
        const m = tok.match(/(\d+(?:\.\d+)?)\s*(k?hz)/i);
        if (m) {
          const val = Number(m[1]);
          if (/^hz$/i.test(m[2]) && val >= 1000) {
            sampleRateLabel = formatSampleRateHz(val);
          } else {
            sampleRateLabel = `${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)} kHz`;
          }
        } else {
          sampleRateLabel = tok;
        }
      }
      continue;
    }
    if (/\b(16|24|32|1)\s*-?\s*bit\b/i.test(tok)) {
      if (!bitDepthLabel) {
        const m = tok.match(/(16|24|32|1)\s*-?\s*bit/i);
        bitDepthLabel = m ? `${m[1]}-bit` : tok;
      }
      continue;
    }
    if (!isPlatformPlaceholderCodec(tok) && !isVideoFormatToken(tok)) {
      // If token is a pure container alongside a distinct audio codec (e.g., "AAC · M4A", "Vorbis · OGG", "PCM · WAV"),
      // record container and prefer the codec token so Códec and Formato display cleanly.
      if (CONTAINER_FORMAT_RE.test(tok) && tokens.some((other) => other !== tok && !CONTAINER_FORMAT_RE.test(other) && !/\d/.test(other))) {
        tokenContainer = tok.toUpperCase() === 'WEBA' ? 'WebM' : tok.toUpperCase();
        continue;
      }
      nameTokens.push(tok);
    }
  }

  const effectiveFileSize =
    (track.fileSize && track.fileSize > 0 ? track.fileSize : 0) ||
    (audioSpecs?.contentLength && audioSpecs.contentLength > 1 ? audioSpecs.contentLength : 0);

  if (!bitrateLabel && effectiveFileSize > 0 && durationSec > 1) {
    const estKbps = Math.round((effectiveFileSize * 8) / 1000 / durationSec);
    if (estKbps >= 24 && estKbps <= 15000) {
      bitrateLabel = `${estKbps} kbps`;
    }
  }

  const rawJoined = nameTokens.join(' · ');
  let codecName =
    rawJoined && !isPlatformPlaceholderCodec(rawJoined)
      ? rawJoined
      : resolveFallbackCodec(track, audioSpecs);

  if (/^AAC\s*·\s*M4A$/i.test(codecName)) {
    codecName = 'AAC';
    if (!tokenContainer) tokenContainer = 'M4A';
  } else if (/^VORBIS\s*·\s*OGG$/i.test(codecName)) {
    codecName = 'Vorbis';
    if (!tokenContainer) tokenContainer = 'OGG';
  } else if (/^PCM\s*·\s*WAV$/i.test(codecName)) {
    codecName = 'PCM';
    if (!tokenContainer) tokenContainer = 'WAV';
  } else if (/^OPUS\s*·\s*AAC$/i.test(codecName)) {
    codecName = 'Opus';
    if (!tokenContainer) tokenContainer = 'WebM';
  }

  const containerFormat =
    tokenContainer || inferContainerFormat(track, audioSpecs, `${codecName} ${cleaned}`);

  const upper = `${codecName} ${containerFormat} ${audioSpecs?.mimeType || ''} ${track.mime || ''} ${track.fileName || ''}`.toUpperCase();
  const isYtSource = Boolean(
    track.youtubeId || extractYouTubeId(track.src || '') || audioSpecs?.source === 'ytmusic'
  );

  if (!sampleRateLabel) {
    if (/\bOPUS\b/.test(upper)) sampleRateLabel = '48 kHz';
    else if (/\bDSD\b|\bDSF\b|\bDFF\b/.test(upper)) sampleRateLabel = '2822.4 kHz';
    else if (/\b(AAC|HE-AAC|M4A|MP3|VORBIS|OGG|FLAC|ALAC|WAV|PCM|AIFF|WMA)\b/.test(upper)) {
      sampleRateLabel = '44.1 kHz';
    }
  }

  if (!bitDepthLabel) {
    if (/\bDSD\b|\bDSF\b|\bDFF\b/.test(upper)) bitDepthLabel = '1-bit';
    else if (/\b(OPUS|AAC|HE-AAC|M4A|MP3|VORBIS|OGG|FLAC|ALAC|WAV|PCM|AIFF|WMA)\b/.test(upper)) {
      bitDepthLabel = '16-bit';
    }
  }

  if (!bitrateLabel) {
    if (/\bHE-AAC\b/.test(upper)) bitrateLabel = '48 kbps';
    else if (/\bOPUS\b/.test(upper) && isYtSource) bitrateLabel = '160 kbps';
    else if (/\b(AAC|M4A)\b/.test(upper) && isYtSource) bitrateLabel = '128 kbps';
    else if (/\b(WAV|PCM|AIFF)\b/.test(upper)) {
      const srK = sampleRateLabel ? parseFloat(sampleRateLabel) : 44.1;
      const bd = bitDepthLabel ? parseInt(bitDepthLabel, 10) : 16;
      if (srK > 0 && bd > 0) {
        bitrateLabel = `${Math.round(srK * bd * 2)} kbps`;
      }
    } else if (/\b(FLAC|ALAC)\b/.test(upper)) {
      bitrateLabel = '~900 kbps';
    } else if (track.platform === 'radio') {
      bitrateLabel = '128 kbps';
    }
  }

  let tier: ParsedCodecSpecs['tier'] = null;
  const srVal = sampleRateLabel ? parseFloat(sampleRateLabel) : 0;
  const bdVal =
    audioSpecs?.bitDepth || (bitDepthLabel ? parseInt(bitDepthLabel, 10) : 0);
  const brVal = bitrateLabel ? parseInt(bitrateLabel.replace(/[^\d]/g, ''), 10) : 0;

  if (/\bDSD\b|\bDSF\b|\bDFF\b/.test(upper) || bdVal >= 24 || srVal >= 88.2) {
    tier = 'HI-RES';
  } else if (/\b(FLAC|ALAC|WAV|PCM|AIFF|APE|WV|WAVPACK)\b/.test(upper)) {
    tier = 'LOSSLESS';
  } else if (brVal >= 256) {
    tier = 'HQ';
  }

  let fileSizeLabel: string | null = null;
  const formatBytes = (bytes: number, approx = false): string => {
    const mb = bytes / (1024 * 1024);
    const val = mb >= 1 ? `${mb.toFixed(mb >= 10 ? 1 : 2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return approx ? `~${val}` : val;
  };
  if (effectiveFileSize > 0) {
    fileSizeLabel = formatBytes(
      effectiveFileSize,
      Boolean(!track.fileSize && audioSpecs?.contentLengthEstimated)
    );
  } else if (brVal > 0 && durationSec > 1) {
    const estBytes = Math.round(((brVal * 1000) / 8) * durationSec);
    if (estBytes > 0) {
      fileSizeLabel = formatBytes(estBytes, true);
    }
  }

  const bitsBitrateLabel =
    [bitDepthLabel, bitrateLabel].filter(Boolean).join(' · ') || null;

  const rawParts = [codecName];
  if (containerFormat && containerFormat.toUpperCase() !== codecName.toUpperCase()) {
    rawParts.push(containerFormat);
  }
  if (bitDepthLabel) rawParts.push(bitDepthLabel);
  if (sampleRateLabel) rawParts.push(sampleRateLabel);
  if (bitrateLabel) rawParts.push(bitrateLabel);
  if (fileSizeLabel) rawParts.push(fileSizeLabel);

  return {
    codecName,
    containerFormat,
    bitrateLabel,
    sampleRateLabel,
    bitDepthLabel,
    bitsBitrateLabel,
    fileSizeLabel,
    tier,
    rawParts,
  };
}

export function resolveTrackCodecSpecs(
  track: Track,
  durationSec: number,
  codecLabel?: string,
  audioSpecs?: AudioStreamSpecs
): ParsedCodecSpecs {
  const displayCodec =
    codecLabel && !isPlatformPlaceholderCodec(codecLabel)
      ? codecLabel
      : resolveFallbackCodec(track, audioSpecs);
  return parseCodecCharacteristics(
    displayCodec,
    track,
    durationSec || track.duration || 0,
    audioSpecs
  );
}

interface CodecFormatBadgeProps {
  specs: ParsedCodecSpecs;
  accentColor: string;
  isPlaying?: boolean;
  es?: boolean;
  comfortable?: boolean;
  onClick?: () => void;
  className?: string;
}

export const CodecFormatBadge: React.FC<CodecFormatBadgeProps> = ({
  specs,
  accentColor,
  isPlaying = false,
  es = false,
  comfortable = false,
  onClick,
  className = '',
}) => {
  const showFormat =
    Boolean(specs.containerFormat) &&
    specs.containerFormat.toUpperCase() !== specs.codecName.toUpperCase() &&
    !specs.codecName.toUpperCase().includes(specs.containerFormat.toUpperCase());

  const baseClass = `px-2.5 ${comfortable ? 'py-1.5' : 'py-1'} rounded-2xl bg-black/55 backdrop-blur-md border border-white/15 shadow-sm flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[10.5px] leading-tight font-mono-tabular text-zinc-100 ${
    onClick ? 'hover:bg-black/75 transition-colors active:scale-[0.98]' : ''
  } ${className}`;

  const content = (
    <>
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPlaying ? 'animate-pulse' : 'opacity-75'}`}
        style={{ backgroundColor: accentColor }}
        aria-hidden="true"
      />
      <span className="font-bold tracking-wide shrink-0" style={{ color: accentColor }}>
        {specs.codecName}
      </span>
      {showFormat && (
        <>
          <span className="text-zinc-500 shrink-0">·</span>
          <span className="text-zinc-200 font-semibold shrink-0">{specs.containerFormat}</span>
        </>
      )}
      {specs.bitDepthLabel && (
        <>
          <span className="text-zinc-500 shrink-0">·</span>
          <span className="text-white font-semibold shrink-0">{specs.bitDepthLabel}</span>
        </>
      )}
      {specs.bitrateLabel && (
        <>
          <span className="text-zinc-500 shrink-0">·</span>
          <span className="text-white font-semibold shrink-0">{specs.bitrateLabel}</span>
        </>
      )}
      {specs.sampleRateLabel && (
        <>
          <span className="text-zinc-500 shrink-0">·</span>
          <span className="text-zinc-200 shrink-0">{specs.sampleRateLabel}</span>
        </>
      )}
      {specs.fileSizeLabel && (
        <>
          <span className="text-zinc-500 shrink-0">·</span>
          <span className="text-zinc-200 shrink-0">{specs.fileSizeLabel}</span>
        </>
      )}
      {specs.tier && (
        <span
          className="ml-0.5 px-1.5 py-[1px] rounded text-[9px] font-bold tracking-wider uppercase shrink-0 text-zinc-950"
          style={{ backgroundColor: accentColor }}
        >
          {specs.tier}
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={baseClass}
        aria-label={
          es ? 'Ver formato de audio original, bits y tamaño' : 'View original audio format, bits, and size'
        }
        title={es ? 'Formato de audio original' : 'Original audio format'}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={baseClass}
      title={es ? 'Formato de audio original' : 'Original audio format'}
    >
      {content}
    </div>
  );
};
