"use client";

import { useEffect, useState } from "react";
import { EpisodePlay } from "@/components/episode-play";
import { OutIcon, PauseIcon, PlayIcon } from "@/components/icons";
import { formatEpisodeDuration } from "@/home/format";
import { useLang, useTexts } from "@/i18n/client";
import { toggleTrack } from "@/player/player";
import { type ResumePoint, resumePoint } from "@/player/resume";
import type { Track } from "@/player/state";
import { browserStorage } from "@/player/store";
import { usePlayer } from "@/player/use-player";
import { TitleName } from "./title-name";

export interface BookChapterRow {
  id: number;
  title: string;
  durationSeconds: number | null;
}

export function BookButton({ tracks }: { tracks: Track[] }) {
  const lang = useLang();
  const t = useTexts();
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
  const resuming = !playing && (active || saved !== null);
  const mainLabel = playing ? t.player.pause : resuming ? t.player.resume : t.record.listenHere;
  const subTitle = active ? activeTitle : resumeTitle;
  const startIndex = active ? activeIndex : (saved?.index ?? 0);
  const labelTitle =
    playing && activeTitle !== null ? activeTitle : resuming && subTitle !== null ? subTitle : null;
  const label =
    labelTitle === null
      ? mainLabel
      : playing
        ? t.player.pauseOf(labelTitle)
        : t.player.resumeOf(labelTitle);

  return (
    <button
      type="button"
      className="action book-go"
      data-state={playing ? "playing" : active ? "paused" : "idle"}
      aria-label={lang === "ru" ? label : undefined}
      onClick={() => toggleTrack(tracks, startIndex)}
    >
      {lang === "en" ? (
        <span className="sr">
          <TitleName text={label} title={labelTitle ?? ""} lang={lang} occurrence="last" />
        </span>
      ) : null}
      <span className="cap" aria-hidden={lang === "en" ? true : undefined}>
        <span className="book-go-text">
          <span className="book-go-main">
            {playing ? <PauseIcon /> : <PlayIcon />}
            {mainLabel}
          </span>
          {subTitle === null ? null : (
            <span className="book-go-sub" lang="ru">
              {subTitle}
            </span>
          )}
        </span>
      </span>
    </button>
  );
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
  const lang = useLang();
  const t = useTexts();
  const name = narrator?.trim();
  const readBy = name !== undefined && name !== "" ? t.book.readBy(name) : null;
  const readByName =
    name !== undefined && name !== "" && readBy !== null ? readBy.lastIndexOf(name) : -1;

  return (
    <>
      <details className="book-chapters">
        <summary>{t.book.chapters(tracks.length)}</summary>
        <ul className="book-chapter-list">
          {chapters.map((chapter, index) => (
            <li key={chapter.id} className="fresh-row book-chapter">
              <EpisodePlay queue={tracks} index={index} title={chapter.title} />
              <span className="book-chapter-text">
                <span className="fresh-title">
                  {index + 1}. <span lang="ru">{chapter.title}</span>
                </span>
                {chapter.durationSeconds === null ? null : (
                  <span className="fresh-meta">
                    {formatEpisodeDuration(chapter.durationSeconds, lang)}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </details>
      <p className="book-note">
        {readBy === null || name === undefined || name === "" ? null : readByName >= 0 ? (
          <>
            {readBy.slice(0, readByName)}
            <span lang="ru">{name}</span>
            {readBy.slice(readByName + name.length)}
          </>
        ) : (
          readBy
        )}
        {t.book.librivoxNote}{" "}
        <a
          href={pageUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t.book.librivoxAria}
        >
          {t.book.librivoxLink}
          <OutIcon />
        </a>
      </p>
    </>
  );
}
