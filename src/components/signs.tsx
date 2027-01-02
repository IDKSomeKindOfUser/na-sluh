import { Fragment, type ReactNode } from "react";
import { caption, hash } from "@/home/drawn";
import type { Lang } from "@/i18n/lang";
import { sharedTexts } from "@/i18n/shared";
import { TOPIC_ID_BY_NAME } from "@/i18n/topics";

interface Paint {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}

function Path({ d, ...paint }: { d: string } & Paint) {
  return <path d={d} {...paint} />;
}

function Dot({ x, y, r, ...paint }: { x: number; y: number; r: number } & Paint) {
  return <circle cx={x} cy={y} r={r} {...paint} />;
}

function Line({ d, width, color = "ink" }: { d: string; width: number; color?: "ink" | "bg" }) {
  return <path d={d} fill="none" stroke={`var(--${color})`} strokeWidth={width} />;
}

function Turn({ angle, children }: { angle: number; children: ReactNode }) {
  return <g transform={`rotate(${angle})`}>{children}</g>;
}

function At({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return <g transform={`translate(${x} ${y})`}>{children}</g>;
}

function pick(index: number, first: ReactNode, second: ReactNode, third: ReactNode): ReactNode {
  return index === 0 ? first : index === 1 ? second : third;
}

function Spark() {
  return <Path d="M0-23L6-6 22 0 6 6 0 23-6 6-22 0-6-6Z" />;
}

function Book() {
  return (
    <>
      <Path d="M-80-48Q-30-65-4-28V62Q-35 33-80 49ZM80-48Q30-65 4-28V62Q35 33 80 49Z" />
      <Path d="M39-58V7L51-3 63 7V-58Z" fill="var(--bg)" />
      <Line d="M-89-38V64Q-35 46 0 75Q35 46 89 64V-38" width={6} />
    </>
  );
}

function sign(topic: string, index: number, seed: number): ReactNode {
  const tilt = 14 + ((seed >>> 14) % 18);
  const size = 25 + ((seed >>> 9) % 12);
  switch (topic) {
    case "games":
      return pick(
        index,
        <>
          <Path d="M-48-47H48Q72-47 78-14L89 40Q87 72 61 57L33 27H-33L-61 57Q-87 72-89 40L-78-14Q-72-47-48-47" />
          <Line d="M-64-10H-20M-42-32V12" width={13} color="bg" />
          <Dot x={34} y={0} r={9} fill="var(--bg)" />
          <Dot x={54} y={-20} r={9} fill="var(--bg)" />
        </>,
        <>
          <Dot x={-25} y={-51} r={26} />
          <Line d="M-25-49L0 29" width={18} />
          <Path d="M-70 22H70L82 62H-82ZM37 2H68V16H37Z" />
          <Line d="M-56 43H-10" width={7} color="bg" />
        </>,
        <Turn angle={tilt - 9}>
          <rect x={-61} y={-61} width={122} height={122} rx={20} />
          {[-34, 34].map((x) => (
            <Fragment key={x}>
              <Dot x={x} y={-34} r={11} fill="var(--bg)" />
              <Dot x={x} y={34} r={11} fill="var(--bg)" />
            </Fragment>
          ))}
          <Dot x={0} y={0} r={11} fill="var(--bg)" />
        </Turn>,
      );
    case "film":
      return pick(
        index,
        <>
          <Path d="M-75-16H75V68H-75Z" />
          <Turn angle={-16}>
            <Path d="M-68-46H83V-21H-68Z" />
            <Line d="M-48-46l17 25M-4-46l17 25M40-46l17 25" width={12} color="bg" />
          </Turn>
          <Line d="M-55 10H55M-55 37H10" width={9} color="bg" />
        </>,
        <>
          <Dot x={0} y={0} r={74} />
          {[0, 72, 144, 216, 288].map((angle) => (
            <Turn key={angle} angle={angle}>
              <Dot x={0} y={-43} r={18} fill="var(--bg)" />
            </Turn>
          ))}
          <Dot x={0} y={0} r={9} fill="var(--bg)" />
          <Path d="M0 64H91V74H0Z" />
        </>,
        <>
          <Dot x={-46} y={-40} r={30} />
          <Dot x={20} y={-40} r={30} />
          <Path d="M-78-5H53V66H-78ZM60 15L92-4V65L60 46Z" />
          <Dot x={-46} y={-40} r={10} fill="var(--bg)" />
          <Dot x={20} y={-40} r={10} fill="var(--bg)" />
        </>,
      );
    case "ai":
      return pick(
        index,
        <>
          <Dot x={0} y={-66} r={12} />
          <Line d="M0-62V-31M-83 12H83" width={11} />
          <rect x={-68} y={-38} width={136} height={104} rx={26} />
          <Dot x={-29} y={4} r={14} fill="var(--bg)" />
          <Dot x={29} y={4} r={14} fill="var(--bg)" />
          <Line d="M-25 41H25" width={8} color="bg" />
        </>,
        <>
          <Path d="M-53-53H53V53H-53Z" />
          {[0, 90].map((angle) => (
            <Turn key={angle} angle={angle}>
              <Line d="M-33-76V76M0-76V76M33-76V76" width={12} />
            </Turn>
          ))}
          <Path d="M-32-32H32V32H-32Z" fill="var(--bg)" />
          <Spark />
        </>,
        <>
          <Line
            d="M-66-43L0-59 66 0 0 59-66-43M-66 43L0-59M-66 43L0 59M-66-43L66 0-66 43"
            width={7}
          />
          <Dot x={-66} y={-43} r={17} />
          <Dot x={-66} y={43} r={17} />
          <Dot x={0} y={-59} r={17} />
          <Dot x={0} y={59} r={17} />
          <Dot x={66} y={0} r={21} />
        </>,
      );
    case "sci":
      return pick(
        index,
        <>
          {[0, 60, 120].map((angle) => (
            <ellipse
              key={angle}
              rx={81}
              ry={size - 5}
              transform={`rotate(${angle + tilt})`}
              stroke="var(--ink)"
              strokeWidth={8}
              fill="none"
            />
          ))}
          <Dot x={0} y={0} r={14} />
          <Turn angle={tilt}>
            <Dot x={81} y={0} r={10} />
          </Turn>
        </>,
        <>
          <Line d="M-36-69H36M-21-66V-17L-66 57Q-72 69-54 69H54Q72 69 66 57L21-17V-66" width={12} />
          <Path d="M-37 5Q0-8 37 5L69 63H-69Z" />
          <Dot x={16} y={28} r={10} fill="var(--bg)" />
          <Dot x={-22} y={46} r={7} fill="var(--bg)" />
          <Dot x={-34} y={-35} r={7} />
        </>,
        <Turn angle={24}>
          <Line d="M-39-70C-39 0 39 0 39 70M39-70C39 0-39 0-39 70" width={14} />
          <Line d="M-37-54H37M-26-31H26M-37 54H37M-26 31H26" width={8} />
        </Turn>,
      );
    case "hist":
      return pick(
        index,
        <Path
          d={`M-77-39L0-${size + 39} 77-39V-28H-77ZM-75 56H75V69H-75ZM-62-20H-39V48H-62ZM-12-20H12V48H-12ZM39-20H62V48H39Z`}
        />,
        <>
          <Path d="M-78 66V-45H-64V-30H-52V-45H-38V0H-23V-70H-8V-55H8V-70H23V0H38V-45H52V-30H64V-45H78V66Z" />
          <Path d="M-16 67V37A16 16 0 0 1 16 37V67ZM-5-32H5V-10H-5Z" fill="var(--bg)" />
        </>,
        <>
          <Path d="M-60-75H60V-62H-60ZM-60 62H60V75H-60Z" />
          <Line d="M-44-62Q-44-16 0 0Q44 16 44 62M44-62Q44-16 0 0Q-44 16-44 62" width={11} />
          <Path d="M-39-36H39L0 1ZM-39 60L0 33 39 60Z" />
        </>,
      );
    case "biz":
      return pick(
        index,
        <>
          <Path d={`M-88 70V46H-44V12H0V-${size}H44V-65H88V70Z`} />
          <Line d="M-83 8L-11-64M-48-64H-11V-27" width={11} />
        </>,
        <>
          <Line d="M-30-30V-63H30V-30" width={13} />
          <Path d="M-80-39H80V60H-80Z" />
          <Line d="M-81-7L0 17 81-7" width={8} color="bg" />
          <Path d="M-12 0H12V34H-12Z" fill="var(--bg)" />
        </>,
        <Path d="M-6-68A69 69 0 1 0 68 6H-6ZM6-79A73 73 0 0 1 79-6H6Z" />,
      );
    case "fic":
      return pick(
        index,
        <Book />,
        <>
          <Path d="M-81-48H81V58H-81Z" />
          <Line d="M-83-37L0 21 83-37M-83 55L-25 1M83 55L25 1" width={9} color="bg" />
          <Dot x={0} y={13} r={20} />
          <Dot x={0} y={13} r={11} fill="var(--bg)" />
        </>,
        <Turn angle={38}>
          <Path d="M0-87Q-70-33-14 40L0 82 14 40Q35 23 37-8L13 5 38-25Q36-60 0-87" />
          <Line d="M0-51V49" width={6} color="bg" />
        </Turn>,
      );
    case "detective":
      return pick(
        index,
        <Turn angle={tilt - 23}>
          <Line d="M22 18L73 69" width={23} />
          <Dot x={-11} y={-15} r={52} fill="var(--bg)" stroke="var(--ink)" strokeWidth={13} />
          <Path d="M-50-15Q-11-69 28-15Q-11 39-50-15" />
          <Dot x={-11} y={-15} r={13} fill="var(--bg)" />
          <Dot x={-11} y={-15} r={6} />
        </Turn>,
        <>
          <Path d="M-90 0Q0-116 90 0Q0 116-90 0" />
          <Dot x={0} y={0} r={40} fill="var(--bg)" />
          <Dot x={0} y={0} r={25} />
          <Dot x={-9} y={-9} r={8} fill="var(--bg)" />
        </>,
        <Turn angle={-27}>
          <Dot x={-40} y={0} r={41} />
          <Path d="M-20-12H85V28H65V11H53V32H33V11H-20Z" />
          <Dot x={-45} y={0} r={17} fill="var(--bg)" />
        </Turn>,
      );
    case "fantasy":
      return pick(
        index,
        <Turn angle={-tilt}>
          <Dot x={0} y={0} r={size + 21} />
          <Line d="M-42-15Q-101-10-101 0T0 16T101 0Q101-10 42-15" width={9} />
          <Line d="M-46 14Q0 20 46 14" width={8} color="bg" />
          <Dot x={61} y={-39} r={10} />
        </Turn>,
        <>
          <Path d="M-12 8V-49L0-82 12-49V8H58V23H8V55L17 64 0 78-17 64-8 55V23H-58V8Z" />
          <Line d="M0-59V3" width={4} color="bg" />
          <At x={-58} y={-21}>
            <Spark />
          </At>
          <At x={50} y={-49}>
            <Spark />
          </At>
        </>,
        <Turn angle={31}>
          <Path d="M0-83Q-48-46-27 36H27Q48-46 0-83M-29-3Q-62 15-54 57L-23 32ZM29-3Q62 15 54 57L23 32ZM-14 44L0 80 14 44Z" />
          <Dot x={0} y={-18} r={15} fill="var(--bg)" />
        </Turn>,
      );
    case "classic":
      return pick(
        index,
        <>
          <Path d="M-47 64H47V76H-47ZM-28 54V-18H28V54ZM-64-29H64L37-15H-37ZM-30-34Q-49-58-8-80Q-17-62 6-57L21-75Q44-52 25-34Z" />
          <Line d="M0-4V42" width={7} color="bg" />
        </>,
        <>
          <Line d="M-46-69C-95-26-57 43 0 43S95-26 46-69M-65-41H65" width={14} />
          <Line d="M-29-40V36M0-40V36M29-40V36" width={7} />
          <Path d="M-14 40H14L44 68H-44Z" />
          <Dot x={-46} y={-64} r={12} />
          <Dot x={46} y={-64} r={12} />
        </>,
        <Turn angle={38}>
          <Path d="M-25 77V37L-53 2 0-83 53 2 25 37V77Z" />
          <Dot x={0} y={-5} r={13} fill="var(--bg)" />
          <Line d="M0-82V0M-28 43H28" width={7} color="bg" />
        </Turn>,
      );
    case "psychology":
      return pick(
        index,
        <>
          <Path d="M-45 72V31A60 60 0 1 1 58-13L78 21H55V47H22V72Z" />
          <Dot x={-2} y={-15} r={30} fill="var(--bg)" />
          <Dot x={-2} y={-15} r={17} />
          <Dot x={-2} y={-15} r={7} fill="var(--bg)" />
        </>,
        [-1, 1].map((side) => (
          <g key={side} transform={`scale(${side} 1)`}>
            <Path d="M5-51C7-87 55-78 53-45Q90-35 73 0Q89 36 51 46Q41 81 5 62Z" />
            <Line d="M23-30Q54-27 47-49M26 41Q20 5 61 10" width={8} color="bg" />
          </g>
        )),
        <>
          <Dot x={0} y={0} r={72} />
          <Dot x={-25} y={-17} r={10} fill="var(--bg)" />
          <Dot x={25} y={-17} r={10} fill="var(--bg)" />
          <Line d="M-39 14Q0 65 39 14" width={11} color="bg" />
        </>,
      );
    case "health":
      return pick(
        index,
        <>
          <Path d="M0 75C-159-30-42-107 0-46C42-107 159-30 0 75" />
          <Line d="M-70 0H-26L-13-25 6 26 21 0H70" width={8} color="bg" />
        </>,
        <Path d="M-24-72H24V-24H72V24H24V72H-24V24H-72V-24H-24Z" />,
        <Turn angle={-42}>
          <Path d="M-40-36H40A36 36 0 0 1 40 36H-40A36 36 0 0 1-40-36" />
          <Path d="M5-24H40A24 24 0 0 1 40 24H5Z" fill="var(--bg)" />
        </Turn>,
      );
    case "travel":
      return pick(
        index,
        <>
          <Path d="M-95 62L-23-66 16 1 45-39 99 62Z" />
          <Path d="M-53 10L-23-42 6 10-13 0-23 12-35 0Z" fill="var(--bg)" />
          <Dot x={52} y={-58} r={14} />
        </>,
        <>
          <Path d="M0 80C-12 62-59 8-59-19A59 59 0 1 1 59-19C59 8 12 62 0 80" />
          <Dot x={0} y={-19} r={25} fill="var(--bg)" />
        </>,
        <Turn angle={tilt}>
          <Line d="M-67 0A67 67 0 1 0 67 0A67 67 0 1 0-67 0" width={11} />
          <Path d="M0-61L23 0 0 61-23 0Z" />
          <Dot x={0} y={0} r={8} fill="var(--bg)" />
        </Turn>,
      );
    case "languages":
      return pick(
        index,
        <>
          <Path d="M-76-63H76V36H-15L-56 72V36H-76Z" />
          <text
            y={12}
            textAnchor="middle"
            fontSize={76}
            fontWeight={800}
            fill="var(--bg)"
            lang="ru"
          >
            Я
          </text>
        </>,
        <>
          <Dot x={0} y={0} r={73} />
          <Line
            d="M-72-23H72M-72 23H72M0-72C-44-44-44 44 0 72C44 44 44-44 0-72"
            width={8}
            color="bg"
          />
        </>,
        <>
          <Path d="M-79-56H-5V44H-79ZM5-44H79V56H5Z" />
          <g textAnchor="middle" fontSize={58} fontWeight={800} fill="var(--bg)">
            <text x={-42} y={15}>
              A
            </text>
            <text x={42} y={27} lang="ru">
              Б
            </text>
          </g>
        </>,
      );
    case "kids":
      return pick(
        index,
        <>
          <Dot x={-46} y={-43} r={27} />
          <Dot x={46} y={-43} r={27} />
          <Dot x={0} y={3} r={64} />
          <Dot x={-24} y={-8} r={8} fill="var(--bg)" />
          <Dot x={24} y={-8} r={8} fill="var(--bg)" />
          <Dot x={0} y={25} r={25} fill="var(--bg)" />
          <Dot x={0} y={19} r={10} />
        </>,
        <>
          <Path d="M-22-21L-53-57Q-81-51-81-24Q-81 17-28 6L-8-5 15 21Q37 51 66 44L76 23Q44 26 26-9L5-47-10-73Z" />
          <Dot x={-36} y={-30} r={6} fill="var(--bg)" />
          <Line d="M-51 9V57M33 25V57M-83 43Q0 91 83 43" width={13} />
        </>,
        <>
          <Path d="M-66 0A66 66 0 0 1 66 0Q51-16 33 0Q16-16 0 0Q-16-16-33 0Q-51-16-66 0" />
          <Line d="M0-74V46Q0 82 32 60L37 46" width={12} />
        </>,
      );
    case "culture":
      return pick(
        index,
        <Turn angle={tilt - 17}>
          <Path d="M22 70C-26 83-86 48-86-3C-86-47-40-77 9-74C53-72 86-47 86-16C86 5 69 14 51 9C31 4 22 17 34 31C49 48 44 64 22 70Z" />
          <Dot x={-55} y={12} r={13} fill="var(--bg)" />
          <Dot x={-49} y={-27} r={13} fill="var(--bg)" />
          <Dot x={-12} y={-47} r={13} fill="var(--bg)" />
          <Dot x={31} y={-42} r={13} fill="var(--bg)" />
          <Path d="M-19 46C-40 37-17 5 2 14C23 24 0 54-19 46Z" fill="var(--bg)" />
        </Turn>,
        <>
          <Turn angle={-tilt / 4 - 8}>
            <Path d="M-80-66Q-38-46 4-66V-24C4 17-23 47-38 47S-80 17-80-24Z" />
            <Path
              d="M-72-19Q-59-19-46-34Q-43-8-72-19ZM-10-19Q-21-19-32-34Q-35-8-10-19ZM-62 16Q-39-22-16 16Q-39 3-62 16Z"
              fill="var(--bg)"
            />
          </Turn>
          <Turn angle={tilt / 4 + 8}>
            <Path
              d="M-7-40Q38-20 83-40V0C83 41 54 71 38 71S-7 41-7 0Z"
              stroke="var(--bg)"
              strokeWidth={8}
            />
            <Path
              d="M4 3Q16-18 30 3Q17 11 4 3ZM46 3Q60-18 72 3Q59 11 46 3ZM13 21Q38 32 63 21Q38 65 13 21Z"
              fill="var(--bg)"
            />
          </Turn>
        </>,
        <Turn angle={(tilt - 22) / 2}>
          <Line d="M-22-40C-83-85-95-7-48 8M22-40C83-85 95-7 48 8" width={13} />
          <Path d="M-37-76H37V-63H-37ZM-25-65H25V-42C25-29 56-30 56-1C56 32 27 44 19 56L32 76H-32L-19 56C-27 44-56 32-56-1C-56-30-25-29-25-42Z" />
          <Line d="M-40-11H40M-38 23H38" width={8} color="bg" />
          <Path
            d="M-36 6L-26-4-16 6-26 16ZM-10 6L0-4 10 6 0 16ZM16 6L26-4 36 6 26 16Z"
            fill="var(--bg)"
          />
        </Turn>,
      );
    default:
      return <Book />;
  }
}

/** Drawn cover «Знаки»: the same slug, title and topic always give the same picture. */
export function DrawnCover({
  slug,
  title,
  topic,
  lang = "ru",
}: {
  slug: string;
  title: string;
  topic: string;
  lang?: Lang;
}) {
  const seed = hash(slug);
  const id = TOPIC_ID_BY_NAME[topic] ?? "";
  const index = seed % 3;
  const mirror = seed & 1 && id !== "languages" && id !== "biz" ? -1 : 1;
  const scale = (72 + ((seed >>> 15) % 16)) / 100;
  const x = 95 + ((seed >>> 3) % 11);
  const y = 76 + ((seed >>> 20) % 7);
  const { lines, size } = caption(title);
  return (
    <svg
      className="missing"
      viewBox="0 0 200 200"
      role="img"
      aria-label={sharedTexts(lang).noCover}
    >
      <rect width="200" height="200" fill="var(--bg)" />
      <Dot
        x={49 + ((seed >>> 6) % 103)}
        y={43 + ((seed >>> 18) % 73)}
        r={49 + ((seed >>> 11) % 43)}
        fill="var(--ink)"
        opacity={0.15}
      />
      <g fill="var(--ink)" transform={`translate(${x} ${y}) scale(${mirror * scale} ${scale})`}>
        {sign(id, index, seed)}
      </g>
      <Path d="M0 158H200V200H0Z" fill="var(--ink)" />
      <g lang="ru" fill="var(--bg)" fontSize={size} fontWeight={800} textAnchor="middle">
        {lines.map((line, i) => (
          <text
            key={`${i}:${line}`}
            x={100}
            y={(lines.length === 1 ? 179 : 170 + i * 18) + Math.round(size * 0.35)}
          >
            {line}
          </text>
        ))}
      </g>
    </svg>
  );
}
