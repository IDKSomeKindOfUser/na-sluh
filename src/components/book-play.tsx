"use client";

import { useEffect, useState } from "react";
import { EpisodePlay } from "@/components/episode-play";
import { OutIcon } from "@/components/icons";
import { formatEpisodeDuration } from "@/home/format";
import { toggleTrack } from "@/player/player";
import { type ResumePoint, resumePoint } from "@/player/resume";
import type { Track } from "@/player/state";
import { browserStorage } from "@/player/store";
import { usePlayer } from "@/player/use-player";

export interface BookChapterRow {
  id: number;
  title: string;
  durationSeconds: number | null;
}

export function BookPlay({
  tracks,
  chapters,
  narrator,
  pageUrl,
}: {
  tracks: Track[];
  chapters: BookChapterRow[];
  narrator: string | null;
  pageUrl: string;
}) {
  const [saved, setSaved] = useState<ResumePoint | null>(null);
  const status = usePlayer((player) => player.status);
  const currentId = usePlayer((player) => player.queue[player.index]?.id ?? null);

  const activeIndex =
    status !== "off" && status !== "ended" && currentId !== null
      ? tracks.findIndex((track) => track.id === currentId)
      : -1;
  const active = activeIndex >= 0;

  useEffect(() => {
    const read = () =>
      setSaved(
        resumePoint(
          browserStorage,
          tracks.map((track) => track.id),
        ),
      );
    read();
    // Pausing and finishing a chapter change the saved records without a storage event.
    if (status === "paused" || status === "ended") read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [tracks, status]);

  const activeTitle = active ? (tracks[activeIndex]?.title ?? null) : null;
  const resumeTitle = saved === null ? null : (tracks[saved.index]?.title ?? null);
  const playing = active && (status === "playing" || status === "loading");
  const mainLabel = playing ? "Пауза" : active || saved !== null ? "Продолжить" : "Слушать здесь";
  const subTitle = active ? activeTitle : resumeTitle;
  const startIndex = active ? activeIndex : (saved?.index ?? 0);
  const label =
    playing && activeTitle !== null
      ? `Пауза: ${activeTitle}`
      : mainLabel === "Продолжить" && subTitle !== null
        ? `Продолжить: ${subTitle}`
        : mainLabel;
  const name = narrator?.trim();

  return (
    <>
      <div className="book-go-wrap">
        <button
          type="button"
          className="action book-go"
          data-state={playing ? "playing" : active ? "paused" : "idle"}
          aria-label={label}
          onClick={() => toggleTrack(tracks, startIndex)}
        >
          <span className="cap">
            <span className="book-go-text">
              <span className="book-go-main">{mainLabel}</span>
              {subTitle === null ? null : <span className="book-go-sub">{subTitle}</span>}
            </span>
          </span>
        </button>
      </div>
      <details className="book-chapters">
        <summary>Главы: {tracks.length}</summary>
        <ul className="book-chapter-list">
          {chapters.map((chapter, index) => (
            <li key={chapter.id} className="fresh-row book-chapter">
              <EpisodePlay queue={tracks} index={index} title={chapter.title} />
              <span className="book-chapter-text">
                <span className="fresh-title">
                  {index + 1}. {chapter.title}
                </span>
                {chapter.durationSeconds === null ? null : (
                  <span className="fresh-meta">
                    {formatEpisodeDuration(chapter.durationSeconds)}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </details>
      <p className="book-note">
        {name !== undefined && name !== "" ? <>Читает {name}. </> : null}
        Запись LibriVox, общественное достояние.{" "}
        <a
          href={pageUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Страница книги на LibriVox (в новой вкладке)"
        >
          Страница на LibriVox
          <OutIcon />
        </a>
      </p>
    </>
  );
}
