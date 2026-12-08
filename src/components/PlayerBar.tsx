import {
  ChevronUp,
  Film,
  Headphones,
  Loader2,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { MediaPlayerControls, MediaPlayerState } from '../hooks/useMediaPlayer';
import { formatTime } from '../utils/format';

interface PlayerBarProps {
  player: MediaPlayerState & MediaPlayerControls;
  onOpenFullPlayer: () => void;
}

export function PlayerBar({ player, onOpenFullPlayer }: PlayerBarProps) {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeatMode,
    audioOnlyForVideo,
    activeCoverUrl,
  } = player;

  if (!currentTrack) {
    return null;
  }

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="player-bar-wrap">
      {/* 上端の極細シークバー（スマホでも現在位置が一目で分かる） */}
      <div className="mini-progress-track">
        <div className="mini-progress-fill" style={{ width: `${progress}%` }} />
      </div>

      <div className="player-bar">
        {/* 左：曲情報（タップでフルプレイヤー展開） */}
        <button
          type="button"
          className="player-now-playing"
          onClick={onOpenFullPlayer}
          aria-label="プレイヤー画面を開く"
        >
          <div className="player-thumb">
            {activeCoverUrl ? (
              <img src={activeCoverUrl} alt="" />
            ) : currentTrack.kind === 'video' ? (
              <Film size={20} />
            ) : (
              <Music size={20} />
            )}
          </div>
          <div className="player-track-info">
            <div className="player-track-title">{currentTrack.title}</div>
            <div className="player-track-sub">
              {currentTrack.folderName}
              {currentTrack.kind === 'video' && (
                <span className="mini-badge">
                  {audioOnlyForVideo ? '動画(音声のみ)' : '動画'}
                </span>
              )}
            </div>
          </div>
          <ChevronUp size={18} className="expand-chevron" />
        </button>

        {/* 中央：再生コントロール + PC用シークバー */}
        <div className="player-center">
          <div className="player-buttons">
            <button
              type="button"
              className={`icon-btn hide-sm ${shuffle ? 'active-ctrl' : ''}`}
              onClick={player.toggleShuffle}
              aria-label="シャッフル"
              title="シャッフル"
            >
              <Shuffle size={16} />
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={player.playPrev}
              aria-label="前の曲"
              title="前の曲"
            >
              <SkipBack size={18} />
            </button>

            <button
              type="button"
              className="play-circle-btn"
              onClick={player.togglePlay}
              aria-label={isPlaying ? '一時停止' : '再生'}
            >
              {isBuffering ? (
                <Loader2 size={20} className="spin" />
              ) : isPlaying ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" />
              )}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => player.playNext(true)}
              aria-label="次の曲"
              title="次の曲"
            >
              <SkipForward size={18} />
            </button>

            <button
              type="button"
              className={`icon-btn hide-sm ${repeatMode !== 'off' ? 'active-ctrl' : ''}`}
              onClick={player.toggleRepeat}
              aria-label="リピート切替"
              title={`リピート: ${repeatMode}`}
            >
              {repeatMode === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
            </button>
          </div>

          <div className="seek-row hide-sm">
            <span className="time-label">{formatTime(currentTime)}</span>
            <input
              type="range"
              className="seek-slider"
              aria-label="再生位置"
              min={0}
              max={duration || 0}
              step={0.5}
              value={Math.min(currentTime, duration || 0)}
              onChange={(e) => player.seekTo(Number(e.target.value))}
            />
            <span className="time-label">{formatTime(duration)}</span>
          </div>
        </div>

        {/* 右：音量・バックグラウンド音声モード・展開 */}
        <div className="player-right hide-sm">
          {currentTrack.kind === 'video' && (
            <button
              type="button"
              className={`icon-btn ${audioOnlyForVideo ? 'active-ctrl' : ''}`}
              onClick={player.toggleAudioOnlyForVideo}
              title={
                audioOnlyForVideo
                  ? '音声のみ再生中（バックグラウンド対応）'
                  : '動画を音声のみモードに切り替え'
              }
              aria-label="動画を音声のみモードに切り替え"
            >
              <Headphones size={16} />
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            onClick={player.toggleMute}
            aria-label={muted ? 'ミュート解除' : 'ミュート'}
          >
            {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            className="volume-slider"
            aria-label="音量"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : volume}
            onChange={(e) => player.setVolume(Number(e.target.value))}
          />
        </div>
      </div>
    </div>
  );
}
