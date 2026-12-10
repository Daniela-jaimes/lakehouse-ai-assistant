import { Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

export function useAmbientAudio() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const userMutedRef = useRef(false);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = 0.42;

    const tryPlay = () => {
      if (userMutedRef.current) return;
      void audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => {
          setPlaying(false);
        });
    };

    tryPlay();

    const unlock = () => {
      tryPlay();
    };

    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });

    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const toggleAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (playing && !muted) {
      audio.pause();
      userMutedRef.current = true;
      setMuted(true);
      setPlaying(false);
      return;
    }

    userMutedRef.current = false;
    setMuted(false);
    void audio
      .play()
      .then(() => setPlaying(true))
      .catch(() => {
        setPlaying(false);
      });
  }, [muted, playing]);

  return { audioRef, isActive: playing && !muted, toggleAudio };
}

interface AudioToggleButtonProps {
  isActive: boolean;
  onToggle: () => void;
}

export function AudioToggleButton({ isActive, onToggle }: AudioToggleButtonProps) {
  return (
    <button
      type="button"
      className={`theme-toggle-btn ${isActive ? 'is-playing' : ''}`}
      onClick={onToggle}
      aria-label={isActive ? 'Silenciar música de fondo' : 'Activar música de fondo'}
      title={isActive ? 'Silenciar música de fondo' : 'Activar música de fondo'}
    >
      {isActive ? <Volume2 size={14} strokeWidth={1.9} /> : <VolumeX size={14} strokeWidth={1.9} />}
      <span>{isActive ? 'Audio' : 'Silencio'}</span>
    </button>
  );
}
