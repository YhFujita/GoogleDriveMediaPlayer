import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaItem, RepeatMode } from '../types/media';
import { fetchFileAsBlobUrl } from '../services/driveApi';
import { buildProxyMediaUrl, isServiceWorkerControlling } from '../services/swBridge';
import {
  buildPlaybackOrder,
  cycleRepeatMode,
  getNextOrderPosition,
  getPrevOrderPosition,
} from '../utils/playlist';

export interface MediaPlayerState {
  queue: MediaItem[];
  playbackOrder: number[];
  orderPos: number;
  currentTrack: MediaItem | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  audioOnlyForVideo: boolean;
  playbackError: string | null;
  activeCoverUrl: string | null;
  isUsingVideoElement: boolean;
}

export interface MediaPlayerControls {
  audioRef: React.RefObject<HTMLAudioElement>;
  videoRef: React.RefObject<HTMLVideoElement>;
  playList: (items: MediaItem[], startIndex?: number, forceShuffle?: boolean) => void;
  selectQueueIndex: (orderPosition: number) => void;
  togglePlay: () => void;
  playNext: (manual?: boolean) => void;
  playPrev: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleAudioOnlyForVideo: () => void;
  clearError: () => void;
}

interface UseMediaPlayerOptions {
  accessToken: string | null;
  swReady: boolean;
  onAuthExpired?: () => void;
}

/**
 * 音声・動画共通のメディアプレイヤー制御フック
 * - 単一の <audio> / <video> 要素を使い回し、iOS バックグラウンド連続再生を維持
 * - Service Worker ストリーミング + Blob URL 自動フォールバック
 * - Media Session API によるロック画面・イヤホン操作対応
 */
export function useMediaPlayer({
  accessToken,
  swReady,
  onAuthExpired,
}: UseMediaPlayerOptions): MediaPlayerState & MediaPlayerControls {
  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [queue, setQueue] = useState<MediaItem[]>([]);
  const [playbackOrder, setPlaybackOrder] = useState<number[]>([]);
  const [orderPos, setOrderPos] = useState<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [audioOnlyForVideo, setAudioOnlyForVideo] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [activeCoverUrl, setActiveCoverUrl] = useState<string | null>(null);

  // 非同期コールバック内で最新状態を参照するための ref
  const queueRef = useRef(queue);
  const orderRef = useRef(playbackOrder);
  const orderPosRef = useRef(orderPos);
  const repeatRef = useRef(repeatMode);
  const tokenRef = useRef(accessToken);
  const audioOnlyRef = useRef(audioOnlyForVideo);
  const activeBlobUrlRef = useRef<string | null>(null);
  const fallbackAttemptedRef = useRef<string | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const playRequestIdRef = useRef(0);

  queueRef.current = queue;
  orderRef.current = playbackOrder;
  orderPosRef.current = orderPos;
  repeatRef.current = repeatMode;
  tokenRef.current = accessToken;
  audioOnlyRef.current = audioOnlyForVideo;

  const currentIndex =
    playbackOrder.length > 0 && orderPos >= 0 && orderPos < playbackOrder.length
      ? playbackOrder[orderPos]
      : -1;
  const currentTrack = currentIndex >= 0 ? queue[currentIndex] ?? null : null;
  const isUsingVideoElement = Boolean(
    currentTrack && currentTrack.kind === 'video' && !audioOnlyForVideo
  );

  /** 現在アクティブな HTMLMediaElement を取得 */
  const getActiveElement = useCallback(
    (track: MediaItem | null, useAudioOnly = audioOnlyRef.current): HTMLMediaElement | null => {
      if (!track) return audioRef.current;
      if (track.kind === 'video' && !useAudioOnly) {
        return videoRef.current;
      }
      return audioRef.current;
    },
    []
  );

  /** 前回の Blob URL を解放 */
  const revokeActiveBlob = useCallback(() => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
  }, []);

  /** 指定トラックを読み込んで再生開始 */
  const loadAndPlayTrack = useCallback(
    async (
      track: MediaItem,
      options: { forceBlob?: boolean; startTime?: number; autoPlay?: boolean } = {}
    ) => {
      const reqId = ++playRequestIdRef.current;
      loadAbortRef.current?.abort();
      const abortController = new AbortController();
      loadAbortRef.current = abortController;

      setPlaybackError(null);
      setIsBuffering(true);
      if (!options.startTime) {
        setCurrentTime(0);
        setDuration(track.durationMillis ? track.durationMillis / 1000 : 0);
      }

      const targetUseVideo = track.kind === 'video' && !audioOnlyRef.current;
      const activeEl = targetUseVideo ? videoRef.current : audioRef.current;
      const inactiveEl = targetUseVideo ? audioRef.current : videoRef.current;

      // 反対側のメディア要素を停止
      if (inactiveEl) {
        inactiveEl.pause();
        inactiveEl.removeAttribute('src');
        inactiveEl.load();
      }

      if (!activeEl) {
        setIsBuffering(false);
        return;
      }

      revokeActiveBlob();

      const useProxy = !options.forceBlob && (swReady || isServiceWorkerControlling());
      let mediaSrc = '';

      if (useProxy) {
        fallbackAttemptedRef.current = null;
        mediaSrc = buildProxyMediaUrl(track.id, track.mimeType);
      } else {
        const token = tokenRef.current;
        if (!token) {
          setIsBuffering(false);
          setPlaybackError('ログインセッションが切れています。再ログインしてください。');
          onAuthExpired?.();
          return;
        }
        try {
          const blobUrl = await fetchFileAsBlobUrl(
            token,
            track.id,
            track.mimeType,
            abortController.signal
          );
          if (reqId !== playRequestIdRef.current) {
            URL.revokeObjectURL(blobUrl);
            return;
          }
          activeBlobUrlRef.current = blobUrl;
          mediaSrc = blobUrl;
        } catch (err) {
          if (abortController.signal.aborted || reqId !== playRequestIdRef.current) return;
          setIsBuffering(false);
          const msg = err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。';
          setPlaybackError(msg);
          if (msg.includes('401')) {
            onAuthExpired?.();
          }
          return;
        }
      }

      if (reqId !== playRequestIdRef.current) return;

      activeEl.volume = volume;
      activeEl.muted = muted;
      activeEl.playbackRate = playbackRate;
      activeEl.src = mediaSrc;
      activeEl.load();

      if (options.startTime && options.startTime > 0) {
        const seekOnce = () => {
          activeEl.removeEventListener('loadedmetadata', seekOnce);
          if (Number.isFinite(activeEl.duration)) {
            activeEl.currentTime = Math.min(options.startTime!, activeEl.duration);
          }
        };
        activeEl.addEventListener('loadedmetadata', seekOnce);
      }

      if (options.autoPlay !== false) {
        try {
          await activeEl.play();
          if (reqId === playRequestIdRef.current) {
            setIsPlaying(true);
            setIsBuffering(false);
          }
        } catch (err) {
          if (reqId !== playRequestIdRef.current) return;
          const errName = err instanceof Error ? err.name : '';
          if (errName === 'AbortError') return;
          setIsPlaying(false);
          setIsBuffering(false);
          if (errName === 'NotAllowedError') {
            setPlaybackError('ブラウザの自動再生制限により一時停止しました。再生ボタンを押してください。');
          }
        }
      } else {
        setIsBuffering(false);
      }
    },
    [muted, onAuthExpired, playbackRate, revokeActiveBlob, swReady, volume]
  );

  /** 次の曲へ進む */
  const playNext = useCallback(
    (manual = true) => {
      const list = queueRef.current;
      const order = orderRef.current;
      const pos = orderPosRef.current;
      const nextPos = getNextOrderPosition(pos, order.length, repeatRef.current, manual);

      if (nextPos === null) {
        setIsPlaying(false);
        return;
      }

      if (nextPos === pos && !manual && repeatRef.current === 'one') {
        const current = list[order[pos]];
        const el = getActiveElement(current);
        if (el) {
          el.currentTime = 0;
          el.play().catch(() => {});
        }
        return;
      }

      setOrderPos(nextPos);
      const nextTrack = list[order[nextPos]];
      if (nextTrack) {
        void loadAndPlayTrack(nextTrack);
      }
    },
    [getActiveElement, loadAndPlayTrack]
  );

  /** 前の曲へ戻る（3秒以上再生済みなら曲頭へ） */
  const playPrev = useCallback(() => {
    const list = queueRef.current;
    const order = orderRef.current;
    const pos = orderPosRef.current;
    const current = list[order[pos]] ?? null;
    const el = getActiveElement(current);

    if (el && el.currentTime > 3) {
      el.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    const prevPos = getPrevOrderPosition(pos, order.length, repeatRef.current);
    if (prevPos === null) return;

    setOrderPos(prevPos);
    const prevTrack = list[order[prevPos]];
    if (prevTrack) {
      void loadAndPlayTrack(prevTrack);
    }
  }, [getActiveElement, loadAndPlayTrack]);

  /** プレイリストをセットして再生開始 */
  const playList = useCallback(
    (items: MediaItem[], startIndex = 0, forceShuffle?: boolean) => {
      if (items.length === 0) return;
      const nextShuffle = forceShuffle ?? shuffle;
      if (forceShuffle !== undefined) {
        setShuffle(forceShuffle);
      }
      const nextOrder = buildPlaybackOrder(items.length, startIndex, nextShuffle);
      const startOrderPos = nextShuffle ? 0 : Math.max(0, Math.min(items.length - 1, startIndex));

      setQueue(items);
      setPlaybackOrder(nextOrder);
      setOrderPos(startOrderPos);
      queueRef.current = items;
      orderRef.current = nextOrder;
      orderPosRef.current = startOrderPos;

      const track = items[nextOrder[startOrderPos]];
      if (track) {
        void loadAndPlayTrack(track);
      }
    },
    [loadAndPlayTrack, shuffle]
  );

  /** キュー内の特定位置の曲を選択して再生 */
  const selectQueueIndex = useCallback(
    (orderPosition: number) => {
      const order = orderRef.current;
      const list = queueRef.current;
      if (orderPosition < 0 || orderPosition >= order.length) return;
      setOrderPos(orderPosition);
      const track = list[order[orderPosition]];
      if (track) {
        void loadAndPlayTrack(track);
      }
    },
    [loadAndPlayTrack]
  );

  /** 再生 / 一時停止トグル */
  const togglePlay = useCallback(() => {
    const track = currentTrack;
    if (!track) return;
    const el = getActiveElement(track);
    if (!el) return;

    if (!el.src) {
      void loadAndPlayTrack(track);
      return;
    }

    if (el.paused) {
      el.play()
        .then(() => {
          setIsPlaying(true);
          setPlaybackError(null);
        })
        .catch(() => {
          void loadAndPlayTrack(track);
        });
    } else {
      el.pause();
      setIsPlaying(false);
    }
  }, [currentTrack, getActiveElement, loadAndPlayTrack]);

  /** シーク */
  const seekTo = useCallback(
    (seconds: number) => {
      const el = getActiveElement(currentTrack);
      if (!el || !Number.isFinite(seconds)) return;
      const clamped = Math.max(0, Math.min(el.duration || duration || seconds, seconds));
      el.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [currentTrack, duration, getActiveElement]
  );

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (clamped > 0) setMuted(false);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = false;
    }
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = false;
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (audioRef.current) audioRef.current.muted = next;
      if (videoRef.current) videoRef.current.muted = next;
      return next;
    });
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    if (audioRef.current) audioRef.current.playbackRate = rate;
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev;
      const list = queueRef.current;
      if (list.length > 0) {
        const curIdx = orderRef.current[orderPosRef.current] ?? 0;
        const nextOrder = buildPlaybackOrder(list.length, curIdx, next);
        const nextPos = next ? 0 : curIdx;
        setPlaybackOrder(nextOrder);
        setOrderPos(nextPos);
      }
      return next;
    });
  }, []);

  const toggleRepeat = useCallback(() => {
    setRepeatMode((prev) => cycleRepeatMode(prev));
  }, []);

  /** 動画を音声のみで再生するモード切替（再生位置を維持して要素を切り替え） */
  const toggleAudioOnlyForVideo = useCallback(() => {
    setAudioOnlyForVideo((prev) => {
      const next = !prev;
      audioOnlyRef.current = next;
      const track = queueRef.current[orderRef.current[orderPosRef.current]];
      if (track && track.kind === 'video') {
        const prevEl = prev ? audioRef.current : videoRef.current;
        const savedTime = prevEl?.currentTime ?? 0;
        const wasPlaying = prevEl ? !prevEl.paused : false;
        window.setTimeout(() => {
          void loadAndPlayTrack(track, { startTime: savedTime, autoPlay: wasPlaying });
        }, 0);
      }
      return next;
    });
  }, [loadAndPlayTrack]);

  // カバー画像の読み込み（SW プロキシまたは Blob URL）
  useEffect(() => {
    let cancelled = false;
    let blobToRevoke: string | null = null;

    if (!currentTrack?.coverFileId) {
      setActiveCoverUrl(currentTrack?.thumbnailLink ?? null);
      return;
    }

    if (swReady || isServiceWorkerControlling()) {
      setActiveCoverUrl(buildProxyMediaUrl(currentTrack.coverFileId));
      return;
    }

    if (!accessToken) {
      setActiveCoverUrl(null);
      return;
    }

    fetchFileAsBlobUrl(accessToken, currentTrack.coverFileId)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
        } else {
          blobToRevoke = url;
          setActiveCoverUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) setActiveCoverUrl(null);
      });

    return () => {
      cancelled = true;
      if (blobToRevoke) URL.revokeObjectURL(blobToRevoke);
    };
  }, [accessToken, currentTrack?.coverFileId, currentTrack?.thumbnailLink, swReady]);

  // <audio> / <video> イベントリスナーの接続
  useEffect(() => {
    const elements = [audioRef.current, videoRef.current].filter(
      (el): el is HTMLAudioElement | HTMLVideoElement => Boolean(el)
    );
    if (elements.length === 0) return;

    const handleTimeUpdate = (e: Event) => {
      const el = e.currentTarget as HTMLMediaElement;
      if (!el.src) return;
      setCurrentTime(el.currentTime);
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
    };

    const handleLoadedMetadata = (e: Event) => {
      const el = e.currentTarget as HTMLMediaElement;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
      setIsBuffering(false);
    };

    const handlePlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };

    const handlePause = (e: Event) => {
      const el = e.currentTarget as HTMLMediaElement;
      if (!el.src) return;
      setIsPlaying(false);
    };

    const handleWaiting = () => setIsBuffering(true);
    const handleCanPlay = () => setIsBuffering(false);

    const handleEnded = (e: Event) => {
      const el = e.currentTarget as HTMLMediaElement;
      if (!el.src) return;
      playNext(false);
    };

    const handleError = (e: Event) => {
      const el = e.currentTarget as HTMLMediaElement;
      if (!el.src) return;
      const track = queueRef.current[orderRef.current[orderPosRef.current]];
      if (!track) return;

      // SW プロキシ再生が失敗した場合、Blob URL 読み込みへ 1 回だけ自動フォールバック
      if (
        el.src.includes('drive-media/') &&
        fallbackAttemptedRef.current !== track.id &&
        tokenRef.current
      ) {
        fallbackAttemptedRef.current = track.id;
        void loadAndPlayTrack(track, { forceBlob: true });
        return;
      }

      setIsPlaying(false);
      setIsBuffering(false);
      setPlaybackError(
        `「${track.title}」を再生できませんでした。非対応コーデック、またはセッション期限切れの可能性があります。`
      );
    };

    for (const el of elements) {
      el.addEventListener('timeupdate', handleTimeUpdate);
      el.addEventListener('loadedmetadata', handleLoadedMetadata);
      el.addEventListener('playing', handlePlaying);
      el.addEventListener('pause', handlePause);
      el.addEventListener('waiting', handleWaiting);
      el.addEventListener('canplay', handleCanPlay);
      el.addEventListener('ended', handleEnded);
      el.addEventListener('error', handleError);
    }

    return () => {
      for (const el of elements) {
        el.removeEventListener('timeupdate', handleTimeUpdate);
        el.removeEventListener('loadedmetadata', handleLoadedMetadata);
        el.removeEventListener('playing', handlePlaying);
        el.removeEventListener('pause', handlePause);
        el.removeEventListener('waiting', handleWaiting);
        el.removeEventListener('canplay', handleCanPlay);
        el.removeEventListener('ended', handleEnded);
        el.removeEventListener('error', handleError);
      }
    };
  }, [loadAndPlayTrack, playNext]);

  // Media Session API 同期（iOS ロック画面・コントロールセンター・イヤホン操作）
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const ms = navigator.mediaSession;
    if (currentTrack) {
      const artwork: MediaImage[] = activeCoverUrl
        ? [{ src: activeCoverUrl, sizes: '512x512', type: 'image/jpeg' }]
        : [{ src: './icon.svg', sizes: '512x512', type: 'image/svg+xml' }];

      try {
        ms.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.folderName,
          album: currentTrack.kind === 'video' ? 'Drive Video' : 'Drive Music',
          artwork,
        });
      } catch {
        // 一部ブラウザでは MediaMetadata 生成時に例外が出る場合があるため無視
      }
    }

    ms.playbackState = isPlaying ? 'playing' : 'paused';
  }, [activeCoverUrl, currentTrack, isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // 未サポートアクションは無視
      }
    };

    safeSet('play', () => togglePlay());
    safeSet('pause', () => togglePlay());
    safeSet('previoustrack', () => playPrev());
    safeSet('nexttrack', () => playNext(true));
    safeSet('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10;
      seekTo(currentTime - offset);
    });
    safeSet('seekforward', (details) => {
      const offset = details.seekOffset ?? 10;
      seekTo(currentTime + offset);
    });
    safeSet('seekto', (details) => {
      if (details.seekTime !== undefined) {
        seekTo(details.seekTime);
      }
    });

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
      safeSet('seekto', null);
    };
  }, [currentTime, playNext, playPrev, seekTo, togglePlay]);

  // ロック画面シークバー位置の更新
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    if (!currentTrack || !Number.isFinite(duration) || duration <= 0) return;

    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate,
        position: Math.min(currentTime, duration),
      });
    } catch {
      // ignore
    }
  }, [currentTime, currentTrack, duration, playbackRate]);

  // アンマウント時のクリーンアップ
  useEffect(() => {
    return () => {
      loadAbortRef.current?.abort();
      revokeActiveBlob();
    };
  }, [revokeActiveBlob]);

  return {
    queue,
    playbackOrder,
    orderPos,
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    muted,
    playbackRate,
    shuffle,
    repeatMode,
    audioOnlyForVideo,
    playbackError,
    activeCoverUrl,
    isUsingVideoElement,
    audioRef,
    videoRef,
    playList,
    selectQueueIndex,
    togglePlay,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    toggleRepeat,
    toggleAudioOnlyForVideo,
    clearError: () => setPlaybackError(null),
  };
}
