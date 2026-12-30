import type { CSSProperties } from "react";
import { ACTIVITIES, TIME_LABELS } from "@/home/recommend";
import type { Activity } from "@/home/types";
import { ActivityDrawing } from "./icons";

interface HomeControlsProps {
  activity: Activity;
  time: number;
  pieces: boolean;
  phone: boolean;
  onActivity: (activity: Activity) => void;
  onTime: (time: number) => void;
  onPieces: () => void;
}

export function HomeControls({
  activity,
  time,
  pieces,
  phone,
  onActivity,
  onTime,
  onPieces,
}: HomeControlsProps) {
  const positions = Array.from({ length: TIME_LABELS.length }, (_, index) => index);
  const label = TIME_LABELS[time] ?? TIME_LABELS[1];
  const knob = `${(time / (TIME_LABELS.length - 1)) * 100}%`;

  // On a phone the switch stands to the right of the slider, on a computer above it.
  // Its place in the page follows, so Tab goes in the order on the screen.
  const toggle = (
    <button className="toggle" type="button" aria-pressed={pieces} onClick={onPieces}>
      Кусками
    </button>
  );

  return (
    <section className="controls wrap" aria-label="Подбор">
      <div>
        <h2>Что делаете?</h2>
        <div className="keys">
          {ACTIVITIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className="key"
              aria-pressed={activity === item.id}
              onClick={() => onActivity(item.id)}
            >
              <ActivityDrawing activity={item.id} />
              <span className="full">{item.name}</span>
              <span className="small">{item.short}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="time">
        <div className="row time-head">
          <label className="duration" htmlFor="duration">
            <span className="full">Время · </span>
            <span id="amount">{label}</span>
          </label>
          {phone ? null : toggle}
        </div>
        <div className="tuner">
          <div className="scale">
            <div className="ticks" aria-hidden="true">
              {positions.map((index) => (
                <i key={index} />
              ))}
            </div>
            <input
              id="duration"
              type="range"
              min="0"
              max={TIME_LABELS.length - 1}
              step="1"
              value={time}
              aria-label="Сколько времени"
              aria-valuetext={label}
              onChange={(event) => onTime(Number(event.target.value))}
            />
            <div className="knob" style={{ "--pos": knob } as CSSProperties} />
          </div>
          <div className="row ends">
            <span>20 минут</span>
            <span>2 часа</span>
          </div>
        </div>
        {phone ? toggle : null}
      </div>
    </section>
  );
}
