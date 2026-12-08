import { useState } from 'react';
import {
  ChevronDown,
  Film,
  Headphones,
  ListMusic,
  Loader2,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { MediaPlayerControls, MediaPlayerState } from '../hooks/useMediaPlayer';
import { formatTime } from '../utils/format';

interface FullPlayerModalProps {
  isOpen: boolean;
  player: MediaPlayerState & MediaPlayerControls;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

/**
 * フルスクリーンプレイヤー兼動画シアタービュー
 * 注意: <video> 要素は DOM からアンマウントしないことで再生状態を途切れさせない
 */
export function FullPlayerModal({ isOpen, player, onClose }: FullPlayerModalProps) {
  const [showQueue, setShowQueue] = useState(false);

  const {
    currentTrack,
    queue,
    playbackOrder,
    orderPos,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    playbackRate,
    shuffle,
    repeatMode,
    audioOnlyForVideo,
    activeCoverUrl,
    isUsingVideoElement,
  } = player;

  return (
    <div
      className={`full-player-overlay ${isOpen ? 'open' : 'closed'}`}
      role="dialog"
      aria-modal={isOpen}
      aria-hidden={!isOpen}
      aria-label="フルプレイヤー"
    >
      <div className="full-player-sheet">
        <div className="full-player-header">
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="プレイヤーを閉じる"
          >
            <ChevronDown size={24} />
          </button>

          <div className="full-player-folder">
            {currentTrack?.folderName || '再生待機中'}
          </div>

          <button
            type="button"
            className={`icon-btn ${showQueue ? 'active-ctrl' : ''}`}
            onClick={() => setShowQueue((v) => !v)}
            aria-label="再生キューを表示"
            title="再生キュー"
          >
            <ListMusic size={20} />
          </button>
        </div>

        <div className="full-player-content">
          {/* 動画要素は常にマウントしておき、動画再生時のみ表示する */}
          <div className={`video-stage ${isUsingVideoElement && !showQueue ? 'visible' : 'hidden'}`}>
            <video
              ref={player.videoRef}
              className="video-element"
              playsInline
              controls
              preload="metadata"
            />
          </div>

          {!showQueue && !isUsingVideoElement && (
            <div className="artwork-stage">
              <div className="artwork-card">
                {activeCoverUrl ? (
                  <img src={activeCoverUrl} alt="" />
                ) : currentTrack?.kind === 'video' ? (
                  <Headphones size={64} />
                ) : (
                  <Music size={64} />
                )}
              </div>
              {currentTrack?.kind === 'video' && audioOnlyForVideo && (
                <div className="bg-audio-pill">
                  <Headphones size={14} /> 動画を音声のみモードで再生中（iPhone バックグラウンド対応）
                </div>
              )}
            </div>
          )}

          {showQueue && (
            <div className="queue-stage">
              <div className="queue-header">
                再生キュー ({orderPos + 1} / {playbackOrder.length})
              </div>
              <div className="queue-list">
                {playbackOrder.map((queueIdx, pos) => {
                  const item = queue[queueIdx];
                  if (!item) return null;
                  const active = pos === orderPos;
                  return (
                    <button
                      key={`${item.id}-${pos}`}
                      type="button"
                      className={`queue-row ${active ? 'active' : ''}`}
                      onClick={() => player.selectQueueIndex(pos)}
                    >
                      <span className="queue-num">{pos + 1}</span>
                      <span className="queue-kind">
                        {item.kind === 'video' ? <Film size={14} /> : <Music size={14} />}
                      </span>
                      <span className="queue-title">{item.title}</span>
                      <span className="queue-folder">{item.folderName}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* トラックタイトル＆オプション */}
          {currentTrack && (
            <div className="full-player-controls">
              <div className="full-track-meta">
                <div>
                  <h2 className="full-track-title">{currentTrack.title}</h2>
                  <p className="full-track-sub">{currentTrack.name}</p>
                </div>

                {currentTrack.kind === 'video' && (
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      audioOnlyForVideo ? 'btn-primary' : 'btn-secondary'
                    }`}
                    onClick={player.toggleAudioOnlyForVideo}
                  >
                    <Headphones size={14} />
                    {audioOnlyForVideo ? '映像を表示' : '音声のみ(BG)'}
                  </button>
                )}
              </div>

              <div className="full-seek-wrap">
                <input
                  type="range"
                  className="seek-slider"
                  aria-label="シークバー"
                  min={0}
                  max={duration || 0}
                  step={0.5}
                  value={Math.min(currentTime, duration || 0)}
                  onChange={(e) => player.seekTo(Number(e.target.value))}
                />
                <div className="full-time-row">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              <div className="full-buttons-row">
                <button
                  type="button"
                  className={`icon-btn ${shuffle ? 'active-ctrl' : ''}`}
                  onClick={player.toggleShuffle}
                  aria-label="シャッフル"
                >
                  <Shuffle size={20} />
                </button>

                <button
                  type="button"
                  className="icon-btn icon-btn-lg"
                  onClick={player.playPrev}
                  aria-label="前の曲"
                >
                  <SkipBack size={26} />
                </button>

                <button
                  type="button"
                  className="play-circle-btn play-circle-lg"
                  onClick={player.togglePlay}
                  aria-label={isPlaying ? '一時停止' : '再生'}
                >
                  {isBuffering ? (
                    <Loader2 size={28} className="spin" />
                  ) : isPlaying ? (
                    <Pause size={28} fill="currentColor" />
                  ) : (
                    <Play size={28} fill="currentColor" />
                  )}
                </button>

                <button
                  type="button"
                  className="icon-btn icon-btn-lg"
                  onClick={() => player.playNext(true)}
                  aria-label="次の曲"
                >
                  <SkipForward size={26} />
                </button>

                <button
                  type="button"
                  className={`icon-btn ${repeatMode !== 'off' ? 'active-ctrl' : ''}`}
                  onClick={player.toggleRepeat}
                  aria-label="リピート"
                >
                  {repeatMode === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
                </button>
              </div>

              <div className="speed-row">
                <span className="speed-label">再生速度</span>
                <div className="speed-pills">
                  {SPEED_OPTIONS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      className={`speed-pill ${playbackRate === rate ? 'active' : ''}`}
                      onClick={() => player.setPlaybackRate(rate)}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
