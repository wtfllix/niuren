"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { GameShareDialog } from "@/components/game-share-dialog";
import { generateBlindGamePoster, type GamePoster } from "@/lib/game-posters";
import { blindContestants, newGameSeed } from "@/lib/games";
import type { PersonSummary } from "@/lib/types";

function useChallengeSeed() {
  const [seed, setSeed] = useState("");
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const url = new URL(window.location.href);
      const current = url.searchParams.get("seed")?.slice(0, 40) || newGameSeed();
      url.searchParams.set("seed", current);
      window.history.replaceState({}, "", `${url.pathname}${url.search}`);
      setSeed(current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const renew = () => {
    const next = newGameSeed();
    const url = new URL(window.location.href);
    url.searchParams.set("seed", next);
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
    setSeed(next);
  };
  return { renew, seed };
}

function BlindSession({ people, seed, onRestart }: { people: PersonSummary[]; seed: string; onRestart: () => void }) {
  const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const contestantIds = useMemo(() => blindContestants(people.map((person) => person.id), seed), [people, seed]);
  const [placements, setPlacements] = useState<(string | null)[]>(() => contestantIds.map(() => null));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [poster, setPoster] = useState<GamePoster | null>(null);
  const [sharing, setSharing] = useState(false);
  const complete = currentIndex >= contestantIds.length;
  const currentPerson = complete ? null : peopleById.get(contestantIds[currentIndex]);

  const placeCurrent = (rankIndex: number) => {
    if (!currentPerson || placements[rankIndex]) return;
    setPlacements((current) => current.map((value, index) => index === rankIndex ? currentPerson.id : value));
    setCurrentIndex((index) => index + 1);
  };

  const shareResult = async () => {
    const rankedPeople = placements.map((personId) => personId ? peopleById.get(personId) : undefined).filter(Boolean) as PersonSummary[];
    if (rankedPeople.length !== placements.length) return;
    setSharing(true);
    try {
      setPoster(await generateBlindGamePoster(rankedPeople, seed));
    } finally {
      setSharing(false);
    }
  };

  if (!contestantIds.length) return <div className="game-empty">还没有可以参加游戏的嘉宾。</div>;

  return (
    <section className="blind-game-board">
      <header className="game-board-header">
        <div><span>BLIND RANKING</span><h1>盲排挑战</h1></div>
        <button type="button" onClick={onRestart}>换一组</button>
      </header>

      {!complete && currentPerson ? (
        <div className="blind-game-play">
          <div className="game-progress"><i><b style={{ width: `${(currentIndex / contestantIds.length) * 100}%` }} /></i><span>{currentIndex + 1} / {contestantIds.length}</span></div>
          <article className="blind-current-person">
            <div className="blind-current-photo">
              {currentPerson.coverImage ? <Image src={currentPerson.coverImage} alt={`${currentPerson.name}的照片`} fill sizes="330px" priority /> : <span>暂无照片</span>}
            </div>
            <p>这一位，你要放在哪里？</p>
            <h2>{currentPerson.name}</h2>
            <small>选定后不能修改，也看不到下一位</small>
          </article>
          <div className="blind-rank-slots" aria-label="选择排名">
            {placements.map((personId, index) => {
              const person = personId ? peopleById.get(personId) : null;
              return (
                <button type="button" key={index} disabled={Boolean(personId)} onClick={() => placeCurrent(index)}>
                  <strong>{index + 1}</strong>
                  {person ? <span>{person.name}</span> : <span>放这里</span>}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="blind-game-result">
          <header><span>挑战完成</span><h2>你的盲排结果</h2></header>
          <ol>
            {placements.map((personId, index) => {
              const person = personId ? peopleById.get(personId) : null;
              if (!person) return null;
              return (
                <li key={person.id}>
                  <strong>{index + 1}</strong>
                  <div>{person.coverImage ? <Image src={person.coverImage} alt="" fill sizes="80px" /> : <span>暂无照片</span>}</div>
                  <span>{person.name}</span>
                </li>
              );
            })}
          </ol>
          <div className="game-result-actions">
            <button type="button" onClick={() => void shareResult()} disabled={sharing}>{sharing ? "正在生成…" : "生成分享图"}</button>
            <button type="button" onClick={onRestart}>再玩一次</button>
          </div>
        </div>
      )}

      {poster ? <GameShareDialog title="分享盲排结果" filename="牛人探花-盲排挑战" poster={poster} onClose={() => setPoster(null)} /> : null}
    </section>
  );
}

export function BlindRankingGame({ people }: { people: PersonSummary[] }) {
  const { renew, seed } = useChallengeSeed();
  if (!seed) return <div className="game-loading">正在准备挑战…</div>;
  return <BlindSession key={seed} people={people} seed={seed} onRestart={renew} />;
}
