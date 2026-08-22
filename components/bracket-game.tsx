"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { GameShareDialog } from "@/components/game-share-dialog";
import { generateBracketGamePoster, type GamePoster } from "@/lib/game-posters";
import { bracketContestants, newGameSeed, roundLabel, type TournamentMatch, type TournamentRound } from "@/lib/games";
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

function BracketSession({ people, seed, onRestart }: { people: PersonSummary[]; seed: string; onRestart: () => void }) {
  const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const initialIds = useMemo(() => bracketContestants(people.map((person) => person.id), seed), [people, seed]);
  const [participants, setParticipants] = useState(initialIds);
  const [matchIndex, setMatchIndex] = useState(0);
  const [roundIndex, setRoundIndex] = useState(0);
  const [roundWinners, setRoundWinners] = useState<string[]>([]);
  const [currentMatches, setCurrentMatches] = useState<TournamentMatch[]>([]);
  const [rounds, setRounds] = useState<TournamentRound[]>([]);
  const [championId, setChampionId] = useState<string | null>(initialIds.length === 1 ? initialIds[0] : null);
  const [poster, setPoster] = useState<GamePoster | null>(null);
  const [sharing, setSharing] = useState(false);

  const leftId = participants[matchIndex];
  const rightId = participants[matchIndex + 1];
  const left = leftId ? peopleById.get(leftId) : null;
  const right = rightId ? peopleById.get(rightId) : null;
  const champion = championId ? peopleById.get(championId) : null;

  const choose = (winnerId: string) => {
    if (!leftId || !rightId) return;
    const nextMatch: TournamentMatch = { leftId, rightId, winnerId };
    const nextMatches = [...currentMatches, nextMatch];
    const nextWinners = [...roundWinners, winnerId];
    const nextIndex = matchIndex + 2;
    const pairedLength = participants.length - (participants.length % 2);
    if (nextIndex < pairedLength) {
      setCurrentMatches(nextMatches);
      setRoundWinners(nextWinners);
      setMatchIndex(nextIndex);
      return;
    }

    const byeIds = participants.length % 2 ? [participants[participants.length - 1]] : [];
    const completedRound: TournamentRound = { matches: nextMatches, byeIds };
    const nextParticipants = [...nextWinners, ...byeIds];
    setRounds((current) => [...current, completedRound]);
    if (nextParticipants.length === 1) {
      setChampionId(nextParticipants[0]);
      return;
    }
    setParticipants(nextParticipants);
    setCurrentMatches([]);
    setRoundWinners([]);
    setMatchIndex(0);
    setRoundIndex((index) => index + 1);
  };

  const shareResult = async () => {
    if (!champion) return;
    setSharing(true);
    try {
      setPoster(await generateBracketGamePoster(champion, rounds, people, seed));
    } finally {
      setSharing(false);
    }
  };

  if (initialIds.length < 2) return <div className="game-empty">至少需要两位嘉宾才能开始冠军赛。</div>;

  return (
    <section className="bracket-game-board">
      <header className="game-board-header">
        <div><span>HEAD TO HEAD</span><h1>二选一冠军赛</h1></div>
        <button type="button" onClick={onRestart}>重新抽签</button>
      </header>

      {!champion && left && right ? (
        <div className="bracket-game-play">
          <div className="bracket-round-heading"><span>第 {roundIndex + 1} 轮</span><strong>{roundLabel(roundIndex, participants.length)}</strong><small>点击一位让她晋级</small></div>
          <div className="bracket-matchup">
            {[left, right].map((person, index) => (
              <button type="button" key={person.id} onClick={() => choose(person.id)}>
                <div>{person.coverImage ? <Image src={person.coverImage} alt={`${person.name}的照片`} fill sizes="360px" priority /> : <span>暂无照片</span>}</div>
                <strong>{person.name}</strong>
                <small>选择晋级</small>
                {index === 0 ? <i>VS</i> : null}
              </button>
            ))}
          </div>
          <div className="bracket-mini-history">
            <span>本轮已完成 {currentMatches.length} 场</span>
            <i><b style={{ width: `${((currentMatches.length) / Math.floor(participants.length / 2)) * 100}%` }} /></i>
          </div>
        </div>
      ) : champion ? (
        <div className="bracket-game-result">
          <p>最终冠军</p>
          <div className="bracket-champion-photo">{champion.coverImage ? <Image src={champion.coverImage} alt={`${champion.name}的照片`} fill sizes="320px" priority /> : <span>暂无照片</span>}</div>
          <h2>{champion.name}</h2>
          <span>经过 {rounds.reduce((sum, round) => sum + round.matches.length, 0)} 场选择胜出</span>
          <div className="game-result-actions">
            <button type="button" onClick={() => void shareResult()} disabled={sharing}>{sharing ? "正在生成…" : "生成冠军海报"}</button>
            <button type="button" onClick={onRestart}>再来一局</button>
          </div>
        </div>
      ) : null}

      {poster ? <GameShareDialog title="分享冠军赛结果" filename="牛人探花-二选一冠军赛" poster={poster} onClose={() => setPoster(null)} /> : null}
    </section>
  );
}

export function BracketGame({ people }: { people: PersonSummary[] }) {
  const { renew, seed } = useChallengeSeed();
  if (!seed) return <div className="game-loading">正在准备对阵…</div>;
  return <BracketSession key={seed} people={people} seed={seed} onRestart={renew} />;
}
