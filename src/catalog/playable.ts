import { sql } from "drizzle-orm";
import { entries, episodes, links } from "@/db/schema";

/**
 * A record can be listened to right here when it has LibriVox chapters with audio
 * or a podcast episode with audio. YouTube recordings open on YouTube.
 */
export function playableHereSql() {
  const librivox = sql`exists (
    select 1 from ${episodes}
    where ${episodes.entryId} = ${entries.id}
      and ${episodes.status} = 'published'
      and ${episodes.audioUrl} is not null
      and ${episodes.url} = (
        select ${links.url} from ${links}
        where ${links.entryId} = ${entries.id}
          and ${links.sourceId} = 'librivox'
          and ${links.hiddenAt} is null
        order by ${links.position}, ${links.id}
        limit 1
      )
  )`;
  const podcast = sql`(
    ${entries.kind} = 'podcast'
    and exists (
      select 1 from ${episodes}
      where ${episodes.entryId} = ${entries.id}
        and ${episodes.status} = 'published'
        and ${episodes.audioUrl} is not null
    )
  )`;
  return sql<boolean>`(${librivox} or ${podcast})`.mapWith(Boolean);
}
