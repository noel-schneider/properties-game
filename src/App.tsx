import { useEffect, useMemo, useRef, useState } from 'react';
import "./App.css";
import "./controls.css";
import Answers from "./Answers";
import Form, { MIN_SELECTED_CONCEPTS } from "./Form";
import Tutorial from "./Tutorial";
import { markTutorialDone, needsTutorial } from "./tour";
import Graph from "./Graph";
import Help from "./Help";
import Hint from "./Hint";
import PropertySheet from "./PropertySheet";
import Scoreboard from "./Scoreboard";
import Sky from "./Sky";
import Summary from "./Summary";
import { SupportInvite } from "./Support";
import Signature from "./Signature";
import SoundNote from "./SoundNote";
import LanguageToggle from "./LanguageToggle";
import Reset from "./Reset";
import SoundToggle from "./SoundToggle";
import MusicToggle from "./MusicToggle";
import MusicVolume from "./MusicVolume";
import Panel from "./achievements/Panel";
import Toast from "./achievements/Toast";
import "./landscape.css";
import { emptyLifetime, emptyProgress, recordEvent } from "./achievements";
import { playFoundNote, playReadyTick, playUnlockChime } from "./achievements/chime";
import {
    emptyRunStats, loadBoard, loadFound, loadLifetime, loadMuted, loadMusic, loadMusicVolume,
    loadRunStats, saveBoard, saveFound, saveLifetime, saveMuted, saveMusic, saveMusicVolume,
    saveRunStats,
} from "./achievements/storage";
import {
    ambientPlaying, layersFor, setAmbientLayers, setAmbientVolume, startAmbient, stopAmbient,
} from "./ambient";
import MusicBench from "./MusicBench";
import BoardBench from "./BoardBench";
import DevPanel from "./DevPanel";
import RevealBench from "./RevealBench";
import type { Reveal } from "./reveal";
import { HINT_SHOWN, hintPair } from "./hints";
import type { RunTally } from "./achievements/storage";
import { CATALOGUE } from "./achievements";
import { formableGroups, isExhausted, mend, openingBoard, refill, topUp, waysWanted } from "./board";
import { getAllConcepts } from "./concepts";
import { countFinds, isFinished, isSpent } from "./game";
import { propertyTally } from "./properties";
import { loadAsked, saveAsked, worthAsking } from "./supporting";
import { isExactLabel } from "./guess";
import { resolveGuess } from "./round";
import { canJoin, joinGroup } from "./join";
import { SHORT_GOAL, clearIfWon, loadMode, saveMode } from "./mode";
import type { Mode } from "./mode";
import { useTranslator } from "./i18n";
import type { Achievement, GameEvent, Progress } from "./achievements";
import type { Solution } from "./hand";

export type Feedback = 'none' | 'correct' | 'wrong' | 'spent';

/** How long a newly dealt concept stays marked, in milliseconds. */
const ARRIVAL_MARK = 2600;

/**
 * How long without a find before the hint button starts shifting its weight.
 *
 * A minute is a long time to be stuck on this board and no time at all to be
 * thinking, which is why nothing is shown — only the way out is pointed at.
 */
const STUCK_AFTER = 60_000;


const pool = getAllConcepts();
const byName = new Map(pool.map((concept) => [concept.name, concept]));

interface AppProps {
    /** Injected so tests can watch the unlock sound without making noise. */
    playChime?: () => void;
    /** Injected too, so the tests can listen without making a sound. */
    playFound?: (step: number) => void;
    /** And the tick that says the box can be typed in now. */
    playReady?: () => void;
}

/**
 * The game, at whichever length is being played.
 *
 * Keyed on the length, so changing it opens the other save from the top rather
 * than carrying one game's board into the other.
 */
function App(props: AppProps) {
    const [mode, setMode] = useState(loadMode);
    const play = (next: Mode) => {
        clearIfWon(next);
        saveMode(next);
        setMode(next);
    };

    return <Game key={mode} {...props} mode={mode} onPlay={play} />;
}

interface GameProps extends AppProps {
    mode: Mode;
    onPlay: (mode: Mode) => void;
}

function Game({
    mode,
    onPlay,
    playChime = playUnlockChime,
    playFound = playFoundNote,
    playReady = playReadyTick,
}: GameProps) {

    const { wordings } = useTranslator();
    const [lifetimeAtStart] = useState(loadLifetime);
    const [found, setFound] = useState<Solution[]>(() => loadFound(mode));

    // A first visit is walked through the two gestures before the game. The
    // rules card is not shown on that visit as well: two lessons back to back,
    // the second a list of what the first just showed, is one too many.
    const [touring, setTouring] = useState(() => needsTutorial(found.length));
    const [touredThisVisit] = useState(touring);
    const endTour = () => {
        markTutorialDone();
        setTouring(false);
    };

    // The board is rebuilt from what was found: which concepts are on screen is
    // presentation, what has been found is the game.
    const [board, setBoard] = useState<string[]>(() => {
        // The board as it was left. It cannot be worked out again: what is
        // dealt is drawn at random around what has been found, so rebuilding
        // it handed back a different set of concepts every time — and somebody
        // stuck on a hard board could refresh their way out of it.
        const kept = loadBoard(mode).filter((name) => byName.has(name));
        if (kept.length > 0) return mend(kept, pool, loadFound(mode));

        const stored = loadFound(mode);
        return stored.length > 0
            ? refill([...new Set(stored.flatMap((g) => g.concepts))], pool, stored, waysWanted())
            : openingBoard(pool, waysWanted());
    });

    // Saved wherever it changes, rather than at each of the places that change
    // it: a deal, a drop, starting over, and the dev bench.
    useEffect(() => saveBoard(board, mode), [board, mode]);

    const [selected, setSelected] = useState<string[]>([]);
    const [feedback, setFeedback] = useState<Feedback>('none');
    // Counted so two drops running with the same verdict are answered twice.
    const [drops, setDrops] = useState(0);
    const [announcing, setAnnouncing] = useState<Achievement[]>([]);
    const [dismissedEnd, setDismissedEnd] = useState(false);

    // Progress is read when an event arrives rather than rendered, so it lives
    // in a ref: a state update per toggle would re-render the board for
    // nothing. Only the earned ids, which the panel shows, are state.
    const progress = useRef<Progress | null>(null);
    if (progress.current === null) {
        progress.current = recordEvent(emptyProgress(lifetimeAtStart), {
            type: 'board-dealt',
            at: Date.now(),
            groups: formableGroups(board, pool, found).length,
        }).progress;
    }

    const [unlocked, setUnlocked] = useState<string[]>(() => progress.current!.lifetime.unlocked);
    const [muted, setMuted] = useState(loadMuted);
    const [music, setMusic] = useState(loadMusic);
    const [musicVolume, setMusicVolume] = useState(loadMusicVolume);
    // Dev only: the orchestra forced to a size. A part arrives every twenty
    // concepts finished — the fifth at the eighty-sixth answer of a game, which
    // is no way to judge whether it belongs in the piece.
    const [forcedLayers, setForcedLayers] = useState<number | null>(null);
    // Dev only: which marks a reveal wears, so the four ways of tying a
    // category's name to its three bubbles can be swapped between on a board
    // that has enough found on it for the difference to show.
    const [reveal, setReveal] = useState<Reveal>('arcs');

    // Dev only: what the board looks like once every finished concept has gone.
    const [swept, setSwept] = useState<string[]>([]);

    /**
     * Nothing found in a while, so the hint button stops being furniture.
     *
     * Not the automatic hint coming back: that lit two concepts at a player
     * who had not asked anything, and a tester read it as being taken by the
     * hand. Nothing is given away here — the button merely says it is there,
     * and pressing it is still the only way to be shown a pair.
     */
    const [stuck, setStuck] = useState(false);

    useEffect(() => {
        setStuck(false);
        const waiting = setTimeout(() => setStuck(true), STUCK_AFTER);
        return () => clearTimeout(waiting);
    }, [found.length]);

    /**
     * The bed follows the switch, and nothing else touches it.
     *
     * A browser will not let audio start without a gesture, so a player who
     * left it on last time gets it back on their first click rather than on
     * arrival — which is also the polite order.
     */
    useEffect(() => setAmbientVolume(musicVolume), [musicVolume]);

    useEffect(() => {
        if (!music) {
            stopAmbient();
            return;
        }

        startAmbient();
        if (ambientPlaying()) return;

        const begin = () => startAmbient();
        document.addEventListener('pointerdown', begin, { once: true });
        document.addEventListener('keydown', begin, { once: true });
        return () => {
            document.removeEventListener('pointerdown', begin);
            document.removeEventListener('keydown', begin);
        };
    }, [music]);

    // Stopped when the game goes, or it outlives the page it belongs to.
    useEffect(() => stopAmbient, []);

    const changeMusicVolume = (level: number) => {
        saveMusicVolume(level);
        setMusicVolume(level);
    };

    const toggleMusic = () => {
        setMusic((playing) => {
            saveMusic(!playing);
            return !playing;
        });
    };
    // Asked once in a player's life, never once per sitting.
    const [askedForSupport, setAskedForSupport] = useState(loadAsked);

    // The two concepts the board is nudging towards, and how many nudges have
    // been given since the last find — the count is what makes the next one
    // point somewhere else.
    const [hinted, setHinted] = useState<string[]>([]);
    const nudges = useRef(0);

    // What the last answer dealt in, marked on the board for a moment. Held
    // here rather than worked out in the graph: only this knows which board a
    // concept arrived on, and a concept that was there before an answer must
    // not light up because the answer moved it.
    const [arriving, setArriving] = useState<string[]>([]);

    useEffect(() => {
        if (arriving.length === 0) return;
        const timer = setTimeout(() => setArriving([]), ARRIVAL_MARK);
        return () => clearTimeout(timer);
    }, [arriving]);

    /**
     * Deals in what a find has earned, and marks what that brought in.
     *
     * One concept per find, which is the reward: a board that does not change
     * when you answer gives you nothing to feel. `topUp` is what holds the
     * floor under that — see it for why one is not always enough.
     *
     * Worked out here and not inside a setBoard updater: an updater has to be
     * pure, and React runs it twice in development to prove it.
     */
    const deal = (current: string[], groups: Solution[]) => {
        const next = topUp(current, pool, groups);
        setArriving(next.filter((name) => !current.includes(name)));
        setBoard(next);
    };

    const tally = useRef<RunTally>(loadRunStats(mode));
    if (tally.current.boards === 0) {
        tally.current = { ...tally.current, boards: 1 };
        saveRunStats(tally.current, mode);
    }

    const bumpTally = (change: Partial<RunTally>) => {
        tally.current = { ...tally.current, ...change };
        saveRunStats(tally.current, mode);
    };

    const toggleMute = () => {
        setMuted((current) => {
            saveMuted(!current);
            return !current;
        });
    };

    const record = (event: GameEvent) => {
        const { progress: next, unlocked: earned } = recordEvent(progress.current!, event);
        progress.current = next;

        if (next.session.streak > tally.current.bestStreak) {
            bumpTally({ bestStreak: next.session.streak });
        }
        if (earned.length === 0) return;

        saveLifetime(next.lifetime);
        setUnlocked(next.lifetime.unlocked);
        setAnnouncing((current) => [...current, ...earned]);
        if (!muted) playChime();
    };

    const dismissAnnouncement = (id: string) => {
        setAnnouncing((current) => current.filter((achievement) => achievement.id !== id));
    };

    /**
     * Puts the whole selection back.
     *
     * Two ways in, because a tester asked for both without knowing they were
     * the same thing: a click on the empty board, and the escape key. Nothing
     * is recorded — dropping a selection is not a move, and the achievement
     * that counts pokes at bubbles should not be fed by undoing them.
     */
    const clearSelection = () => {
        setSelected((current) => (current.length === 0 ? current : []));
    };

    /**
     * Escape clears the selection, unless something modal wants the key.
     *
     * The rules card on arrival, the confirmation before starting over and the
     * help sheet all close on escape, and a key answered twice is one of the
     * two answers going wrong. Whatever is open gets it; the board gets it
     * when nothing is.
     */
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (document.querySelector('[role="dialog"]')) return;
            clearSelection();
        };

        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);

    const toggleConcept = (name: string) => {
        setFeedback('none');

        const next = selected.includes(name)
            ? selected.filter((n) => n !== name)
            : [...selected, name];

        // The third pick is the one that turns the box from grey to live, and
        // a player whose eyes are on the board misses that. Said on the way up
        // only: a fourth concept changes nothing, and nor does coming back down
        // to three from above.
        const unlocked =
            selected.length < MIN_SELECTED_CONCEPTS && next.length === MIN_SELECTED_CONCEPTS;
        if (unlocked && !muted) playReady();

        setSelected(next);
        record({ type: 'concept-toggled', name });
    };

    const submitGuess = (guess: string): boolean => {
        const outcome = resolveGuess(selected, guess, { wordings, pool, found });

        record({
            type: 'guess',
            at: Date.now(),
            correct: outcome.correct,
            property: outcome.property,
            exactName:
                outcome.property !== undefined && isExactLabel(outcome.property, guess, wordings),
            selection: selected,
            groupSize: outcome.correct ? selected.length : undefined,
        });

        if (!outcome.correct) {
            bumpTally({ wrong: tally.current.wrong + 1 });
            setFeedback(outcome.reason === 'spent' ? 'spent' : 'wrong');
            return false;
        }

        bumpTally({ correct: tally.current.correct + outcome.points });
        // After the event, so the note is the one for where the run now stands.
        if (!muted) playFound(progress.current!.session.streak);

        // Each concept that has just run out of properties is announced, so the
        // achievements can count them.
        const wasFinished = board.filter((name) => {
            const concept = byName.get(name);
            return concept && isFinished(concept, found);
        }).length;
        const nowFinished = board.filter((name) => {
            const concept = byName.get(name);
            return concept && isFinished(concept, outcome.found);
        }).length;
        for (let i = wasFinished; i < nowFinished; i++) {
            record({ type: 'concept-finished', at: Date.now() });
        }

        setSelected([]);
        setFeedback('correct');
        setFound(outcome.found);
        saveFound(outcome.found, mode);

        // Finished concepts stay on the board, small and faded; fresh ones come
        // in beside them so there is always something left to work on.
        deal(board, outcome.found);
        return true;
    };

    /**
     * A concept dropped onto a category already found.
     *
     * Settled here rather than in the board, because it is a guess like any
     * other: it can be wrong, and a wrong one costs what a wrong typed answer
     * costs. Offering the target only where the answer is right would hand the
     * player the answer with the gesture.
     */
    const dropInto = (indexes: number[], name: string) => {
        const concept = byName.get(name);
        if (!concept || indexes.length === 0) return;

        setDrops((made) => made + 1);
        // Several groups on one spot were all aimed at: any of them will do.
        const index = indexes.find((i) => canJoin(concept, found[i], found));
        if (index === undefined) {
            bumpTally({ wrong: tally.current.wrong + 1 });
            record({
                type: 'guess', at: Date.now(), correct: false,
                exactName: false, selection: [name],
            });
            setFeedback('wrong');
            return;
        }

        const next = joinGroup(found, index, name);
        bumpTally({ correct: tally.current.correct + 1 });
        record({
            type: 'guess', at: Date.now(), correct: true, property: found[index].property,
            exactName: false, selection: [name], groupSize: next[index].concepts.length,
        });
        if (!muted) playFound(progress.current!.session.streak);
        if (isFinished(concept, next)) record({ type: 'concept-finished', at: Date.now() });

        setSelected([]);
        setFeedback('correct');
        setFound(next);
        saveFound(next, mode);
        deal(board, next);
    };

    /**
     * Throws away every achievement earned.
     *
     * The counts behind them go with the list. Clearing only the earned ids
     * would leave the twenty categories still counted as found, and the
     * achievement for finding twenty would announce itself again the moment
     * anything else happened.
     *
     * No event is recorded on the way out, so nothing is earned by the act of
     * clearing — one of them is given simply for playing at a certain hour.
     */
    const forgetAchievements = () => {
        const blank = emptyLifetime();
        saveLifetime(blank);
        progress.current = emptyProgress(blank);
        setUnlocked([]);
    };

    const playAgain = () => {
        // Starting the whole game over starts its counts over with it. A short
        // one is a dozen finds: what they add up to has to carry from one to
        // the next, or finding twenty categories could never be reached.
        const { lifetime } = progress.current!;
        const kept = mode === 'short' ? lifetime : { ...emptyLifetime(), unlocked: lifetime.unlocked };
        saveLifetime(kept);
        saveFound([], mode);

        const fresh = openingBoard(pool, waysWanted());
        progress.current = recordEvent(emptyProgress(kept), {
            type: 'board-dealt',
            at: Date.now(),
            groups: formableGroups(fresh, pool, []).length,
        }).progress;

        tally.current = { ...emptyRunStats(), boards: 1 };
        saveRunStats(tally.current, mode);
        setFound([]);
        setBoard(fresh);
        setSelected([]);
        setFeedback('none');
        setDismissedEnd(false);
    };

    const concepts = board.map((name) => byName.get(name)).filter((c): c is NonNullable<typeof c> => !!c);
    // Against the whole game, not against the board: the board grows as it is
    // played, and a fraction of it falls as concepts arrive even though the
    // player has done nothing wrong.
    //
    // Worked out only when something is found, because it walks the pool once
    // per concept — and this renders on every frame while the board settles.
    const finishedCount = useMemo(
        () => pool.filter((concept) => isSpent(concept, found, pool)).length,
        [found],
    );
    /**
     * The board changed, so a nudge given for the old one has nothing to say.
     *
     * The count goes with it: the next hint on a fresh board should start from
     * its first pair rather than wherever the last board had got to.
     */
    useEffect(() => {
        nudges.current = 0;
        setHinted([]);
    }, [found, board]);

    // A nudge leaves on its own. Nothing else takes it away, since the player
    // asked for it and may well be looking somewhere else when it lands.
    useEffect(() => {
        if (hinted.length === 0) return;

        const timer = setTimeout(() => setHinted([]), HINT_SHOWN);
        return () => clearTimeout(timer);
    }, [hinted]);

    /**
     * Two of a trio that can be made, because the player asked.
     *
     * Each press points somewhere else — a different group where there is one,
     * and otherwise a different two of the same group. A button that lights the
     * same pair twice reads as broken rather than as insistent.
     */
    const askForHint = () => {
        const pair = hintPair(formableGroups(board, pool, found), nudges.current++);
        if (pair) setHinted(pair);
    };

    // How much of this game is behind the player, from nothing to all of it.
    const risen = mode === 'short'
        ? Math.min(1, countFinds(found) / SHORT_GOAL)
        : finishedCount / pool.length;

    // The orchestra grows with the game: one more part every twenty concepts
    // finished, up to five, and as many over the course of a short one. Set
    // here rather than inside the player, which has no idea what a concept is.
    useEffect(() => {
        setAmbientLayers(forcedLayers ?? layersFor(Math.floor(risen * pool.length)));
    }, [risen, forcedLayers]);

    // Walks the pool once, so it is worked out when something is found rather
    // than on every frame the board settles through.
    const namedSoFar = useMemo(() => propertyTally(found, pool), [found]);
    const left = formableGroups(board, pool, found).length;
    // Not merely "no trio can be formed": a concept can still be dropped into
    // a category already found, and there are fourteen such moves waiting at
    // the moment the last trio goes.
    const exhausted = isExhausted(pool, found);
    const finds = countFinds(found);
    const won = mode === 'short' ? finds >= SHORT_GOAL : exhausted;
    const doneFor = won && !dismissedEnd;

  return (
      <>
          <Sky risen={risen} />
          {/* Every tool in one column, folded away in a built game, imports
              and all. */}
          {import.meta.env.DEV && (
          <DevPanel>
          <Answers board={board} pool={pool} found={found} enabled />
          {(
              <BoardBench
                  finished={board.filter((name) => {
                      const concept = byName.get(name);
                      return concept && isSpent(concept, found, pool);
                  }).length}
                  swept={swept.length}
                  onSweep={() => {
                      const going = board.filter((name) => {
                          const concept = byName.get(name);
                          return concept && isSpent(concept, found, pool);
                      });
                      setSwept(going);
                      setBoard(board.filter((name) => !going.includes(name)));
                  }}
                  onRestore={() => {
                      setBoard([...board, ...swept]);
                      setSwept([]);
                  }}
                  onJump={(answers) => {
                      // The board a game would have reached, played out by
                      // always taking the first group going. Dev only: a board
                      // eighty answers in is otherwise half an hour away.
                      let next = openingBoard(pool, waysWanted());
                      let groups: Solution[] = [];
                      for (let turn = 0; turn < answers; turn++) {
                          const options = formableGroups(next, pool, groups);
                          if (options.length === 0) break;
                          groups = [...groups, { property: options[0].property, concepts: options[0].concepts }];
                          next = refill(next, pool, groups, waysWanted());
                      }
                      setSwept([]);
                      setSelected([]);
                      setFeedback('none');
                      setFound(groups);
                      saveFound(groups, mode);
                      setBoard(next);
                  }}
              />
          )}
          {(
              <RevealBench reveal={reveal} onPick={setReveal} />
          )}
          {(
              <MusicBench
                  forced={forcedLayers}
                  onPick={(count) => {
                      setForcedLayers(count);
                      if (!music) toggleMusic();
                  }}
              />
          )}
          </DevPanel>
          )}
          {/* After the tutorial: it would sit under the tutorial's card. */}
          {!touring && <SoundNote muted={muted} />}
          {!touring && (
              <>
                  <Scoreboard finds={finds} goal={mode === 'short' ? SHORT_GOAL : undefined} finished={finishedCount} total={pool.length} remaining={left} />
                  <PropertySheet rows={namedSoFar} />
              </>
          )}
          <div className="corner corner--top-right">
              {/* Neither has anything to act on during the tutorial: its board
                  has one answer, and it is not the game to start over. */}
              {!touring && <Hint available={left > 0} urging={stuck} onAsk={askForHint} />}
              <Help greet={!touredThisVisit} />
              <LanguageToggle />
              {!touring && <Reset onReset={playAgain} mode={mode} onSwitch={onPlay} />}
              <SoundToggle muted={muted} onToggle={toggleMute} />
              <MusicToggle playing={music} onToggle={toggleMusic} />
              <MusicVolume level={musicVolume} playing={music} onChange={changeMusicVolume} />
          </div>
          {touring ? (
              <Tutorial pool={pool} muted={muted} playFound={playFound} playReady={playReady} onDone={endTour} />
          ) : (
              <>
                  <Graph concepts={concepts} pool={pool} selected={selected} found={found} arriving={arriving} hinted={hinted} reveal={reveal} onToggle={toggleConcept} onDropInto={dropInto} onClear={clearSelection} />
                  <Form selected={selected} feedback={feedback} drops={drops} placing={left === 0 && !exhausted} onSubmit={submitGuess} />
              </>
          )}
          <div className="corner corner--bottom-left">
              <Signature />
          </div>
          {!touring && (
          <div className="corner corner--bottom-right">
              <Panel unlocked={unlocked} onForget={forgetAchievements} />
          </div>
          )}
          {!touring && worthAsking({ finds, asked: askedForSupport }) && (
              <SupportInvite onDismiss={() => { saveAsked(); setAskedForSupport(true); }} />
          )}
          <Toast unlocked={announcing} onDismiss={dismissAnnouncement} />
          {doneFor && (
              <Summary
                  mode={mode}
                  stats={{
                      categories: found.length,
                      boards: tally.current.boards,
                      correct: tally.current.correct,
                      wrong: tally.current.wrong,
                      bestStreak: tally.current.bestStreak,
                      achievements: unlocked.length,
                      totalAchievements: CATALOGUE.length,
                  }}
                  onPlayAgain={playAgain}
                  onKeepPlaying={() => (mode === 'short' ? onPlay('full') : setDismissedEnd(true))}
              />
          )}
      </>
  );
}

export default App;
