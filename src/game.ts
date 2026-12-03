// Game bootstrap: renderer + assets + terrain + instanced batches (soldiers, horses,
// 6 gib pools, blood bursts, RG8 decals, breakable props, smoke puffs) + screen splatter +
// 16-voice partitioned AudioEngine + 1:400 Planning Table + 7-battle Campaign & Marengo FSM +
// MainMenu / SkirmishModal / PocketWatch / PostBattleDispatch / TextbookCard / PauseModal / F9 Admin.
import * as THREE from "three";
import { GameRenderer, type Tier } from "./render/renderer";
import { loadAssets, type Assets } from "./render/assets";
import { applyEnv, ENV, ENV_DEFAULT, setEnemyUniform } from "./render/env";
import { SoldierInstanced } from "./render/soldierInstanced";
import { HorseInstanced } from "./render/horseInstanced";
import { GibPools, BloodBursts } from "./render/gibPools";
import { BreakablePropsBatch, DecalBatch, SmokePool } from "./render/decalTerrain";
import { ScreenSplatter } from "./render/screenSplatter";
import { TerrainMesh } from "./render/terrainMesh";
import { PlayerViewmodel, IDLE_VM, type VmInput } from "./render/playerViewmodel";
import { PlanningTable3D, type TacticalTack } from "./render/planningTable";
import { FogGovernor, HorizonPhantoms, runBootTierProbe } from "./render/fogGovernor";
import { Hud } from "./ui/hud";
import { BootWarning } from "./ui/BootWarning";
import { PauseModal } from "./ui/PauseModal";
import { PocketWatchUI } from "./ui/PocketWatch";
import { PostBattleDispatch, type DispatchSummary } from "./ui/PostBattleDispatch";
import { AdminDrawerF9 } from "./ui/AdminDrawerF9";
import { MainMenu } from "./ui/MainMenu";
import { SkirmishModal } from "./ui/SkirmishModal";
import { TextbookCard } from "./ui/TextbookCard";
import { InputRouter } from "./input/inputContext";
import { AudioEngine } from "./audio/audioEngine";
import { BALANCE, patchBalance } from "./data/balance";
import { getBattleConfig, type BattleConfig } from "./data/battles";
import { isMarshalAudioMuted, marshalIndexOf } from "./data/marshals";
import { MarengoFSM, TentDilemmaFSM } from "./sim/dilemmaFSM";
import {
  applyDilemmaToCampaign,
  burnCampaign,
  commitBattleOutcome,
  createNewCampaign,
  createPivot1809Campaign,
  createSkirmishCampaign,
  currentBattleConfig,
  evaluateBattleOutcome,
  loadCampaign,
  saveCampaign,
  type CampaignState,
  type StorageLike,
} from "./sim/campaignState";
import { Sim, type FrameInput } from "./sim/stepSim";
import { PROP_KIND } from "./sim/props";
import { stageProgress } from "./sim/weapons";
import { S_ALIVE } from "./sim/worldSoA";
import { ANIM, DEFAULT_MODIFIERS, ORDER, SLOT, type Action, type BattleStartModifiers, type SkirmishConfig } from "./sim/types";

export interface GameHandle {
  gr: GameRenderer;
  sim: Sim;
  assets: Assets;
  router: InputRouter;
  hud: Hud;
  bootWarning: BootWarning;
  pause: PauseModal;
  admin: AdminDrawerF9;
  watch: PocketWatchUI;
  dispatch: PostBattleDispatch;
  mainMenu: MainMenu;
  skirmish: SkirmishModal;
  textbook: TextbookCard;
  table: PlanningTable3D;
  fogGovernor: FogGovernor;
  phantoms: HorizonPhantoms;
  dilemma: TentDilemmaFSM;
  marengo: MarengoFSM;
  campaign: () => CampaignState;
  prewarmDone: () => boolean;
  vm: PlayerViewmodel;
  audio: AudioEngine;
  gibs: GibPools;
  decals: DecalBatch;
  smoke: SmokePool;
  splatter: ScreenSplatter;
  dispose(): void;
}

const MELEE_PHASE_SEC = [1, 0.18, 0.1, 0.38];

function getBrowserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Battle & Skirmish Population
 * ------------------------------------------------------------------ */

export function spawnBattle(
  sim: Sim,
  cfg: BattleConfig,
  campaign: CampaignState,
  mods: BattleStartModifiers = DEFAULT_MODIFIERS,
): void {
  const w = sim.world;
  const hf = sim.hf;
  const fm = sim.formations;
  fm.clear();
  sim.props.clear();

  const totalFrSquads = Math.max(1, Math.min(6, cfg.friendlySquads + mods.extraSquads));
  const totalEnSquads = Math.max(1, Math.min(6, cfg.enemySquads));
  const baseMorale = Math.max(40, Math.min(130, BALANCE.morale.lineStart + mods.startingMorale));

  const frWing = fm.addNode("WING", 0, -1, { x: 0, z: -26, yaw: 0, order: ORDER.ADVANCE });
  const frDiv = fm.addNode("DIVISION", 0, frWing.id, { x: 0, z: -26, yaw: 0, order: ORDER.ADVANCE });
  const slotPos = { x: 0, z: 0 };
  let firstFrSqId = -1;

  for (let s = 0; s < totalFrSquads; s++) {
    const sx = (s - (totalFrSquads - 1) * 0.5) * 20;
    const sz = -24 - (s % 2) * 4;
    const sq = fm.addNode("SQUAD", 0, frDiv.id, { x: sx, z: sz, yaw: 0, files: 8, order: ORDER.ADVANCE, volleyCd: 3.0 + s * 0.8 });
    if (firstFrSqId < 0) firstFrSqId = sq.id;
    for (let k = 0; k < 22; k++) {
      const i = w.allocSoldier();
      if (i < 0) break;
      fm.slotWorldPos(sq, k, slotPos);
      w.sFaction[i] = 0;
      fm.assignSoldier(w, i, sq.id, k);
      w.sPosX[i] = slotPos.x;
      w.sPosZ[i] = slotPos.z;
      w.sPosY[i] = hf.heightAt(slotPos.x, slotPos.z);
      w.sYaw[i] = 0;
      w.sAnim[i] = ANIM.IDLE;
      w.sMorale[i] = baseMorale;
      w.sChambered[i] = 1;
      w.sReserve[i] = 24;
    }
  }

  // Spawn living Core Besties present in this battle (dead/defected friends stay absent -> Cold Replacement / empty chair)
  let mOffset = 0;
  for (const mId of cfg.marshalsPresent) {
    if (campaign.marshals[mId] === "KIA" || campaign.marshals[mId] === "DEFECTED") continue;
    const slot = w.allocSoldier();
    if (slot < 0) break;
    const mx = -6 + mOffset * 5;
    const mz = -21;
    w.sFaction[slot] = 2;
    w.sEagle[slot] = mOffset === 0 ? 1 : 0;
    w.sMarshal[slot] = marshalIndexOf(mId);
    if (firstFrSqId >= 0) fm.assignSoldier(w, slot, firstFrSqId, 0);
    w.sPosX[slot] = mx;
    w.sPosZ[slot] = mz;
    w.sPosY[slot] = hf.heightAt(mx, mz);
    w.sYaw[slot] = 0;
    w.sMorale[slot] = BALANCE.morale.guardStart;
    w.sChambered[slot] = 1;
    mOffset++;
  }

  // Enemy Wing -> Division -> Squads
  const enWing = fm.addNode("WING", 1, -1, { x: 0, z: 28, yaw: Math.PI, order: ORDER.HOLD });
  const enDiv = fm.addNode("DIVISION", 1, enWing.id, { x: 0, z: 28, yaw: Math.PI, order: ORDER.HOLD });
  for (let s = 0; s < totalEnSquads; s++) {
    const sx = (s - (totalEnSquads - 1) * 0.5) * 20;
    const sz = 27 + (s % 2) * 5;
    const sq = fm.addNode("SQUAD", 1, enDiv.id, { x: sx, z: sz, yaw: Math.PI, files: 8, order: ORDER.HOLD, volleyCd: 4.0 + s * 0.9 });
    for (let k = 0; k < 22; k++) {
      const i = w.allocSoldier();
      if (i < 0) break;
      fm.slotWorldPos(sq, k, slotPos);
      w.sFaction[i] = 1;
      fm.assignSoldier(w, i, sq.id, k);
      w.sPosX[i] = slotPos.x;
      w.sPosZ[i] = slotPos.z;
      w.sPosY[i] = hf.heightAt(slotPos.x, slotPos.z);
      w.sYaw[i] = Math.PI;
      w.sAnim[i] = ANIM.IDLE;
      w.sMorale[i] = BALANCE.morale.lineStart;
      w.sChambered[i] = 1;
      w.sReserve[i] = 24;
    }
  }

  // 2-State Snap-Shatter breakable props
  const propSpots: Array<[number, number, number, number]> = [
    [PROP_KIND.WOODEN_FENCE, -14, -14, 0.1],
    [PROP_KIND.WOODEN_FENCE, -8, -14, 0],
    [PROP_KIND.WOODEN_FENCE, 9, -14, -0.1],
    [PROP_KIND.WOODEN_FENCE, 15, -14, 0.05],
    [PROP_KIND.ARTILLERY_CART, -16, -24, 0.5],
    [PROP_KIND.ARTILLERY_CART, 17, 24, -0.6],
    [PROP_KIND.EARTHWORK_REDOUBT, -12, 22, Math.PI],
    [PROP_KIND.EARTHWORK_REDOUBT, 12, 22, Math.PI],
    [PROP_KIND.VILLAGE_BARN, -26, 20, 0.3],
    [PROP_KIND.VILLAGE_BARN, 28, -22, -0.2],
  ];
  for (const [kind, px, pz, yaw] of propSpots) {
    sim.props.add(kind as 0 | 1 | 2 | 3, px, hf.heightAt(px, pz), pz, yaw);
  }

  for (let h = 0; h < cfg.horses; h++) {
    const i = w.allocHorse();
    if (i < 0) break;
    const x = 14 + (h % 4) * 2.6;
    const z = -18 - Math.floor(h / 4) * 3;
    w.hPosX[i] = x;
    w.hPosZ[i] = z;
    w.hPosY[i] = hf.heightAt(x, z);
    w.hYaw[i] = 0.1 * (h - 2.5);
    w.hHp[i] = BALANCE.horses.hp;
  }

  const p = sim.player;
  p.x = 0;
  p.z = -20.4;
  p.y = hf.heightAt(0, -20.4);
  p.yaw = 0;
  p.pitch = 0;
  w.sPosX[p.slot] = p.x;
  w.sPosY[p.slot] = p.y;
  w.sPosZ[p.slot] = p.z;
  w.sYaw[p.slot] = 0;
  if (firstFrSqId >= 0) w.sSquad[p.slot] = firstFrSqId;
  w.sRankIdx[p.slot] = 4;

  // Apply campaign relics + modifiers
  for (const r of campaign.relics) sim.addRelic(r);
  if (mods.ammo === "PLENTY") {
    sim.musket.reserve = 36;
    sim.pistol.reserve = 18;
  } else if (mods.ammo === "SCARCE") {
    sim.musket.reserve = 10;
    sim.pistol.reserve = 6;
  }
  if (mods.artillerySalvos > 0) sim.spawnCanisterBarrage(mods.artillerySalvos);
  sim.whispers.importArray(campaign.seenHints);
}

/** Backwards-compatible Lodi skirmish spawn helper. */
export function spawnSkirmish(sim: Sim): void {
  const c = createNewCampaign();
  spawnBattle(sim, getBattleConfig("LODI"), c);
}

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

const ACTIONS: Action[] = [];

export async function startGame(canvas: HTMLCanvasElement): Promise<GameHandle> {
  const storage = getBrowserStorage();
  let savedCareer = loadCampaign(storage);
  let campaign: CampaignState = savedCareer ? { ...savedCareer } : createNewCampaign();
  let activeMods: BattleStartModifiers = { ...DEFAULT_MODIFIERS };
  let activeCfg: BattleConfig = currentBattleConfig(campaign);

  const gr = new GameRenderer(canvas);
  applyEnv(ENV_DEFAULT);
  gr.scene.background = new THREE.Color(ENV_DEFAULT.sky);
  gr.setTier(campaign.settings.qualityTier);

  const assets = await loadAssets();

  let sim = new Sim({
    seed: activeCfg.seed,
    battleId: activeCfg.id,
    finaleVariant: activeCfg.finaleVariant,
    officer: campaign.rank !== "GRUNT",
  });
  spawnBattle(sim, activeCfg, campaign, activeMods);
  sim.attachFrustum((x, z) => gr.inFrustum(x, z));

  let terrain = new TerrainMesh(sim.hf);
  const soldiers = new SoldierInstanced(assets.soldier, assets.palette);
  const horses = new HorseInstanced(assets.horse, assets.palette);
  const gibs = new GibPools(assets.gibs, assets.palette);
  const bursts = new BloodBursts();
  let decals = new DecalBatch(sim.hf);
  let propBatch = new BreakablePropsBatch(sim.props, assets.props, assets.palette);
  const smokePool = new SmokePool();
  const splatter = new ScreenSplatter(document.getElementById("splatter") as HTMLCanvasElement | null);
  const audio = new AudioEngine();
  const table = new PlanningTable3D();
  const fogGovernor = new FogGovernor();
  const phantoms = new HorizonPhantoms();
  const dilemma = new TentDilemmaFSM();
  const marengo = new MarengoFSM();

  let liveTacks: TacticalTack[] = [];
  let battleElapsed = 0;
  let continuousHoldSec = 0;
  let battleEnded = false;
  let startFrAlive = 0;
  let startEnAlive = 0;
  let lastMarengoSub: string | null = null;
  let lastDilemmaElsterBlown = false;
  let prewarmDone = false;

  gr.scene.add(
    terrain.mesh,
    propBatch.mesh,
    decals.mesh,
    soldiers.mesh,
    horses.mesh,
    gibs.group,
    bursts.mesh,
    smokePool.mesh,
    phantoms.mesh,
    table.root,
  );

  const vm = new PlayerViewmodel(assets.palette);
  gr.camera.rotation.order = "YXZ";
  gr.camera.add(vm.root);
  gr.scene.add(gr.camera);

  const applyTierCaps = (t: Tier): void => {
    gr.setTier(t);
    fogGovernor.setTier(t);
    gibs.setCap(gr.caps.gibs);
    decals.setCap(gr.caps.decals);
    smokePool.setCap(gr.caps.smoke);
    campaign.settings.qualityTier = t;
  };
  applyTierCaps(campaign.settings.qualityTier);

  gr.registerReupload(() => {
    soldiers.reupload();
    horses.reupload();
    terrain.reupload();
    gibs.reupload();
    bursts.reupload();
    decals.reupload();
    propBatch.reupload();
    smokePool.reupload();
    phantoms.reupload();
    vm.reupload();
  });

  const uiRoot = document.getElementById("ui-root") as HTMLElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;
  const hud = new Hud(hudRoot);
  const router = new InputRouter(canvas);

  let started = false;
  let enemyGunCd = 7;
  let lastLookDX = 0;
  let lastLookDY = 0;
  let recoilVis = 0;
  let last = performance.now();

  const frame: FrameInput = {
    move: { fwd: 0, side: 0, sprint: false, ads: false, vault: false, lookDX: 0, lookDY: 0, sens: BALANCE.player.mouseSens, busy: false },
    actions: ACTIONS,
    actionCount: 0,
    lmbPress: false,
    rmbPress: false,
    lmbHeld: false,
    rmbHeld: false,
  };

  function syncAudioMutes(): void {
    for (const [mId, st] of Object.entries(campaign.marshals)) {
      if (isMarshalAudioMuted(st)) {
        audio.muteMarshal(marshalIndexOf(mId as keyof typeof campaign.marshals));
      }
    }
  }

  function loadBattle(cfg: BattleConfig, mods: BattleStartModifiers = DEFAULT_MODIFIERS): void {
    activeCfg = cfg;
    activeMods = { ...mods };
    battleElapsed = 0;
    continuousHoldSec = 0;
    battleEnded = false;
    lastMarengoSub = null;
    lastDilemmaElsterBlown = false;

    // Apply lighting & uniform palette (with optional Skirmish weather override)
    const env = { ...cfg.env };
    if (mods.weather === "CLEAR") {
      env.fogNear = 90;
      env.fogFar = 450;
    } else if (mods.weather === "FOG") {
      env.fogNear = 18;
      env.fogFar = 140;
    } else if (mods.weather === "RAIN") {
      env.sky = 0x5c6670;
      env.fog = 0x6f7a85;
      env.fogNear = 28;
      env.fogFar = 210;
    }
    applyEnv(env);
    fogGovernor.setBaseFog(env.fogNear, env.fogFar);
    gr.scene.background = new THREE.Color(env.sky);
    setEnemyUniform(
      cfg.enemyUniform.coat,
      cfg.enemyUniform.collar,
      cfg.enemyUniform.facings,
      cfg.enemyUniform.plume,
      cfg.enemyUniform.trousers,
    );

    // Rebuild Sim, terrain mesh, RG8 decal batch, and breakable props for this battle
    sim = new Sim({
      seed: cfg.seed,
      battleId: cfg.id,
      finaleVariant: cfg.finaleVariant,
      officer: campaign.rank !== "GRUNT",
    });
    spawnBattle(sim, cfg, campaign, mods);
    sim.attachFrustum((x, z) => gr.inFrustum(x, z));

    gr.scene.remove(terrain.mesh, decals.mesh, propBatch.mesh);
    terrain.dispose();
    decals.dispose();
    propBatch.dispose();
    terrain = new TerrainMesh(sim.hf);
    decals = new DecalBatch(sim.hf);
    propBatch = new BreakablePropsBatch(sim.props, assets.props, assets.palette);
    decals.setCap(gr.caps.decals);
    gr.scene.add(terrain.mesh, decals.mesh, propBatch.mesh);

    liveTacks = cfg.tacks.map((t) => ({
      id: t.id,
      name: t.name,
      worldX: t.x,
      worldZ: t.z,
      owner: t.initialOwner,
    }));
    table.syncFromBattle(sim.hf, liveTacks, campaign.marshals, cfg.hasPlanningTable);

    startFrAlive = sim.world.aliveCount(0) + sim.world.aliveCount(2);
    startEnAlive = sim.world.aliveCount(1);
    syncAudioMutes();

    if (cfg.id === "MARENGO") {
      marengo.start(sim.player.x, sim.player.z);
      sim.respawnConstraints = marengo.respawnAnchor();
    } else {
      marengo.reset();
      sim.respawnConstraints = {};
    }
  }

  function openMainMenu(): void {
    started = false;
    pause.close();
    admin.close();
    watch.close();
    dispatch.close();
    skirmish.close();
    textbook.close();
    hud.clear();
    router.setContext("MENU");
    if (document.pointerLockElement === canvas) document.exitPointerLock();

    savedCareer = loadCampaign(storage);
    table.syncFromBattle(sim.hf, liveTacks, (savedCareer ?? campaign).marshals, false);
    table.setVisible(true);
    mainMenu.open(savedCareer, campaign.pivot1809Unlocked);
  }

  function launchCurrentBattle(skipDilemma = false): void {
    const cfg = currentBattleConfig(campaign);
    loadBattle(cfg, activeMods);
    mainMenu.close();
    skirmish.close();
    dispatch.close();
    textbook.close();
    pause.close();
    admin.close();

    if (skipDilemma || cfg.isInterlude) {
      enterCombat();
      hud.showBanner(cfg.title, `${cfg.year} · ${cfg.theater}`);
      return;
    }

    const ok = dilemma.start(cfg.id, {
      allowInterrupt: campaign.pivot1809Unlocked || campaign.veterans > 0,
      extendedWatch: BALANCE.input.extendedWatch || campaign.settings.extendedWatch,
      hasMassenaWatch: sim.hasMassenaWatch,
    });
    if (!ok) {
      enterCombat();
      return;
    }
    started = true;
    audio.unlock();
    router.setContext("TENT_DILEMMA");
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    table.setVisible(true);
    watch.open(dilemma);
  }

  function persistIfAllowed(): void {
    campaign.seenHints = sim.whispers.exportArray();
    campaign.relics = Array.from(sim.relics);
    campaign.settings.mouseSens = BALANCE.player.mouseSens;
    campaign.settings.masterVolume = BALANCE.audio.masterVolume;
    campaign.settings.brutality = BALANCE.gore.reducedMode ? "REDUCED" : "FULL";
    campaign.settings.extendedWatch = BALANCE.input.extendedWatch;
    if (campaign.persistWrites) {
      saveCampaign(campaign, storage);
      savedCareer = loadCampaign(storage);
    }
  }

  function showBattleDispatch(victory: boolean, reason: string): void {
    battleEnded = true;
    router.setContext("PAUSED");
    router.flush();
    sim.paused = true;
    if (document.pointerLockElement === canvas) document.exitPointerLock();

    const frAlive = sim.world.aliveCount(0) + sim.world.aliveCount(2);
    const enAlive = sim.world.aliveCount(1);
    const summary: DispatchSummary = {
      battleId: activeCfg.id,
      battleTitle: activeCfg.title,
      missionIndex: activeCfg.missionIndex,
      victory,
      reason,
      durationSec: battleElapsed,
      friendlyCasualties: Math.max(0, startFrAlive - frAlive),
      enemyCasualties: Math.max(0, startEnAlive - enAlive),
      playerKills: sim.playerKills,
      tacksHeld: liveTacks.filter((t) => t.owner === "FRENCH").length,
      rank: campaign.rank,
      marshals: { ...campaign.marshals },
      relics: Array.from(sim.relics),
      fateFlags: {
        witnessedDesaix: campaign.witnessedDesaix,
        coalitionBroken: campaign.coalitionBroken,
        lannesSurvived: campaign.lannesSurvived,
        elsterBridgeHeld: campaign.elsterBridgeHeld,
        insubordinationCount: campaign.insubordinationCount,
        napoleonFavor: campaign.napoleonFavor,
      },
      recentBonds: campaign.bonds.slice(-3),
      isSkirmish: !campaign.persistWrites,
    };
    dispatch.open(summary);
  }

  function openFinaleChronicle(victory: boolean): void {
    dispatch.close();
    const frAlive = sim.world.aliveCount(0) + sim.world.aliveCount(2);
    const enAlive = sim.world.aliveCount(1);
    textbook.open({
      state: campaign,
      victory,
      playerKills: sim.playerKills,
      friendlyCasualties: Math.max(0, startFrAlive - frAlive),
      enemyCasualties: Math.max(0, startEnAlive - enAlive),
    });
  }

  // ---- UI Modules
  const mainMenu = new MainMenu(uiRoot, {
    onContinue: () => {
      const loaded = loadCampaign(storage);
      if (loaded) campaign = loaded;
      activeMods = { ...DEFAULT_MODIFIERS };
      launchCurrentBattle();
    },
    onNewCareer: () => {
      burnCampaign(storage);
      const keepPivot = savedCareer?.pivot1809Unlocked === true || campaign.pivot1809Unlocked;
      campaign = createNewCampaign({ pivot1809Unlocked: keepPivot });
      saveCampaign(campaign, storage);
      activeMods = { ...DEFAULT_MODIFIERS };
      launchCurrentBattle();
    },
    onPivot1809: () => {
      campaign = createPivot1809Campaign({ seenHints: campaign.seenHints, settings: campaign.settings });
      saveCampaign(campaign, storage);
      activeMods = { ...DEFAULT_MODIFIERS };
      launchCurrentBattle();
    },
    onSandbox: () => {
      mainMenu.close();
      skirmish.open();
    },
  });

  const skirmish = new SkirmishModal(uiRoot, {
    onLaunch: (cfg: SkirmishConfig) => {
      patchBalance({ gore: { reducedMode: cfg.brutality === "REDUCED" } });
      campaign = createSkirmishCampaign(cfg, campaign.settings);
      activeMods = { ...cfg.modifiers };
      launchCurrentBattle();
    },
    onCancel: () => {
      skirmish.close();
      openMainMenu();
    },
  });

  const pause = new PauseModal(uiRoot, {
    onResume: () => enterCombat(),
    onReturnToTitle: () => {
      persistIfAllowed();
      openMainMenu();
    },
    onTier: (t: Tier) => applyTierCaps(t),
  });
  pause.setTier(campaign.settings.qualityTier);

  const watch = new PocketWatchUI(uiRoot, {
    onPick: (k) => {
      dilemma.choose(k, router.context);
      watch.sync(dilemma);
    },
    onLaunch: (res) => {
      dilemma.stampWaxSeal();
      table.triggerWaxSeal();
      applyDilemmaToCampaign(campaign, activeCfg.id, res.effect);
      sim.applyDilemmaEffect(res.effect);
      lastDilemmaElsterBlown = res.effect.muratAbandonsBridge;
      if (res.effect.fogDensityMult !== 1) {
        ENV.uFogFar.value = Math.max(80, activeCfg.env.fogFar / res.effect.fogDensityMult);
      }
      persistIfAllowed();
      watch.close();
      table.setVisible(false);
      enterCombat();
      hud.showBanner(activeCfg.title, `${activeCfg.year} · ${activeCfg.theater}`);
    },
  });

  const dispatch = new PostBattleDispatch(uiRoot, {
    onNextMission: () => {
      const outcome = commitBattleOutcome(campaign, {
        battleId: activeCfg.id,
        victory: true,
        tacksHeld: liveTacks.filter((t) => t.owner === "FRENCH").length,
        lannesDiedInBattle: campaign.marshals.LANNES === "KIA",
        elsterBridgeBlown: lastDilemmaElsterBlown,
        relicsCollected: Array.from(sim.relics),
      });
      persistIfAllowed();
      if (outcome.historyBreaksShockwave) hud.triggerHistoryBreaks();
      if (outcome.careerComplete) {
        openFinaleChronicle(true);
      } else {
        launchCurrentBattle();
      }
    },
    onRetry: () => {
      launchCurrentBattle();
    },
    onAcceptDefeat: () => {
      commitBattleOutcome(campaign, {
        battleId: activeCfg.id,
        victory: false,
        acceptedDefeat: true,
        tacksHeld: liveTacks.filter((t) => t.owner === "FRENCH").length,
      });
      persistIfAllowed();
      launchCurrentBattle();
    },
    onSealHistory: () => {
      commitBattleOutcome(campaign, {
        battleId: activeCfg.id,
        victory: false,
        acceptedDefeat: true,
        tacksHeld: liveTacks.filter((t) => t.owner === "FRENCH").length,
      });
      persistIfAllowed();
      openFinaleChronicle(false);
    },
    onReturnToTitle: () => {
      persistIfAllowed();
      openMainMenu();
    },
  });

  const textbook = new TextbookCard(uiRoot, {
    onReturnToTitle: () => openMainMenu(),
  });

  let preAdminContext: "COMBAT" | "TENT_DILEMMA" | "MENU" = "COMBAT";
  const admin = new AdminDrawerF9(uiRoot, {
    onClose: () => toggleAdmin(false),
    onSpawnCanister: () => sim.spawnCanisterBarrage(4),
    onTriggerMarshalFall: () => sim.triggerMarshalFall(0),
    onSkipToPivot: () => {
      toggleAdmin(false);
      campaign = createPivot1809Campaign({ seenHints: campaign.seenHints, settings: campaign.settings });
      launchCurrentBattle();
    },
    getFateLedger: () => ({
      witnessedDesaix: campaign.witnessedDesaix,
      coalitionBroken: campaign.coalitionBroken,
      lannesSurvived: campaign.lannesSurvived,
      elsterBridgeHeld: campaign.elsterBridgeHeld,
      insubordinationCount: campaign.insubordinationCount,
      napoleonFavor: campaign.napoleonFavor,
    }),
    onFateLedgerChange: (patch) => {
      Object.assign(campaign, patch);
      persistIfAllowed();
    },
  });

  function toggleAdmin(force?: boolean): void {
    const next = force !== undefined ? force : !admin.isOpen;
    if (next) {
      if (router.context === "COMBAT" || router.context === "TENT_DILEMMA" || router.context === "MENU") {
        preAdminContext = router.context;
      }
      pause.close();
      router.setContext("PAUSED");
      router.flush();
      sim.paused = true;
      admin.open();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    } else {
      admin.close();
      if (preAdminContext === "COMBAT" && started) {
        enterCombat();
      } else {
        router.setContext(preAdminContext);
      }
    }
  }

  function enterCombat(): void {
    started = true;
    mainMenu.close();
    skirmish.close();
    watch.close();
    table.setVisible(false);
    admin.close();
    pause.close();
    audio.unlock();
    audio.setMasterVolume(BALANCE.audio.masterVolume);
    router.setContext("COMBAT");
    void canvas.requestPointerLock();
  }

  function pauseGame(): void {
    if (!started || router.context !== "COMBAT") return;
    if (admin.isOpen || dispatch.isOpen || textbook.isOpen) return;
    router.setContext("PAUSED");
    router.flush();
    sim.paused = true;
    sim.mapHeld = false;
    hud.clear();
    audio.suspend();
    pause.open();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  canvas.addEventListener("click", (e) => {
    if (admin.isOpen) {
      toggleAdmin(false);
      return;
    }
    if (router.context === "TENT_DILEMMA" && table.root.visible) {
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ndcY = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
      const hit = table.pickTack(ndcX, ndcY, gr.camera);
      if (hit >= 0) table.selectTack(hit);
    }
  });

  document.addEventListener("pointerlockchange", () => {
    router.flush();
    if (document.pointerLockElement !== canvas) {
      if (router.context === "COMBAT") pauseGame();
    } else if (pause.isOpen) {
      pause.close();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      router.flush();
      pauseGame();
    }
  });

  function updateTacks(dt: number): void {
    const w = sim.world;
    const capR2 = 14 * 14;
    for (const tack of liveTacks) {
      let fr = 0;
      let en = 0;
      for (let i = 0; i < w.sHigh; i++) {
        if (w.sState[i] !== S_ALIVE) continue;
        const dx = w.sPosX[i] - tack.worldX;
        const dz = w.sPosZ[i] - tack.worldZ;
        if (dx * dx + dz * dz > capR2) continue;
        if (w.sFaction[i] === 1) en++;
        else fr++;
      }
      if (fr > en + 1) tack.owner = "FRENCH";
      else if (en > fr + 1) tack.owner = "ENEMY";
      else if (fr > 0 && en > 0) tack.owner = "CONTESTED";
    }
    const held = liveTacks.filter((t) => t.owner === "FRENCH").length;
    if (held >= 4) continuousHoldSec += dt;
    else continuousHoldSec = 0;
  }

  function stepBattleRules(dt: number): void {
    if (battleEnded) return;
    battleElapsed += dt;
    updateTacks(dt);

    let marengoDone = false;
    if (activeCfg.id === "MARENGO") {
      const mOut = marengo.step(dt, sim.player.x, sim.player.z);
      sim.respawnConstraints = marengo.respawnAnchor();
      if (mOut.playerInvulnerable) {
        sim.world.sSpawnGrace[sim.player.slot] = Math.max(sim.world.sSpawnGrace[sim.player.slot], 0.5);
      }
      if (mOut.subtitle) lastMarengoSub = mOut.subtitle;
      marengoDone = mOut.phase === "COMPLETE";
    }

    let frSqTotal = 0;
    let frSqRout = 0;
    let enSqTotal = 0;
    let enSqRout = 0;
    for (const sq of sim.formations.squads) {
      if (sq.faction === 1) {
        enSqTotal++;
        if (sq.routing || sq.avgMorale < BALANCE.morale.routAt) enSqRout++;
      } else {
        frSqTotal++;
        if (sq.routing || sq.avgMorale < BALANCE.morale.routAt) frSqRout++;
      }
    }

    const evalRes = evaluateBattleOutcome({
      battleId: activeCfg.id,
      elapsedSec: battleElapsed,
      tacksHeld: liveTacks.filter((t) => t.owner === "FRENCH").length,
      totalTacks: liveTacks.length,
      continuousHoldSec,
      enemySquadsTotal: enSqTotal,
      enemySquadsRouting: enSqRout,
      friendlySquadsTotal: frSqTotal,
      friendlySquadsRouting: frSqRout,
      marengoComplete: marengoDone,
    });
    if (evalRes.ended) {
      showBattleDispatch(evalRes.victory, evalRes.reason);
    }
  }

  const vmInput: VmInput = { ...IDLE_VM };

  function drainEvents(dt: number): void {
    const ev = sim.events;
    hud.consume(ev);
    gibs.consume(ev);
    bursts.consume(ev);
    decals.consume(ev);
    smokePool.consume(ev);
    splatter.consume(ev);
    audio.consume(ev, dt, sim.player.x, sim.player.z, sim.player.yaw);
  }

  // ---- 17+ Boot Warning & Pre-Warm Shield (30-frame tier probe + scale(0.001) frustumCulled=false compileAsync)
  const bootWarning = new BootWarning(uiRoot, {
    onBrutalityChange: (b) => {
      campaign.settings.brutality = b;
    },
    onEnterCamp: (b) => {
      campaign.settings.brutality = b;
      patchBalance({ gore: { reducedMode: b === "REDUCED" } });
      audio.unlock();
      audio.setMasterVolume(BALANCE.audio.masterVolume);
      openMainMenu();
    },
  });

  // Load initial battle behind the 17+ Boot Warning, run 30-frame silent hardware probe & compileAsync()
  loadBattle(activeCfg, activeMods);
  table.setVisible(true);
  router.setContext("MENU");

  void (async () => {
    // 1. Silent 30-frame hardware tier probe (Low 1.0 / Med 1.25 / High 1.5)
    const detectedTier = await runBootTierProbe((done, total) => {
      bootWarning.setProgress((done / total) * 0.65, `Probing graphics tier (${done}/${total} frames)…`);
    });
    applyTierCaps(detectedTier);
    pause.setTier(detectedTier);

    // 2. Mount scale(0.001) frustumCulled=false dummies of every battlefield pool with final shadow/fog flags
    bootWarning.setProgress(0.75, `Compiling WebGL2 shaders (${detectedTier})…`);
    const dummyGroup = new THREE.Group();
    const ident = new THREE.Matrix4();
    const makeDummy = (src: THREE.Mesh): THREE.Mesh => {
      const m =
        src instanceof THREE.InstancedMesh
          ? new THREE.InstancedMesh(src.geometry, src.material, 1)
          : new THREE.Mesh(src.geometry, src.material);
      if (m instanceof THREE.InstancedMesh) {
        m.setMatrixAt(0, ident);
        m.instanceMatrix.needsUpdate = true;
      }
      m.scale.setScalar(0.001);
      m.frustumCulled = false;
      return m;
    };
    const dummyMatTargets: THREE.Mesh[] = [
      soldiers.mesh,
      horses.mesh,
      bursts.mesh,
      decals.mesh,
      propBatch.mesh,
      smokePool.mesh,
      phantoms.mesh,
      terrain.mesh,
    ];
    for (const src of dummyMatTargets) {
      dummyGroup.add(makeDummy(src));
    }
    for (const child of gibs.group.children) {
      if (child instanceof THREE.Mesh) {
        dummyGroup.add(makeDummy(child));
      }
    }
    gr.scene.add(dummyGroup);
    try {
      await gr.compile();
    } catch {
      // Non-fatal fallback on older software contexts
    }
    gr.scene.remove(dummyGroup);
    for (const child of dummyGroup.children) {
      if (child instanceof THREE.InstancedMesh) child.dispose();
    }

    prewarmDone = true;
    bootWarning.markReady(detectedTier);
  })();

  function tick(now: number): void {
    const rawDt = Math.max(0.0005, (now - last) / 1000);
    const dt = Math.max(0, Math.min(rawDt, 0.05));
    last = now;

    const combat = started && router.context === "COMBAT";
    const inTent = router.context === "TENT_DILEMMA";
    const inMenu = router.context === "MENU";

    if (combat && prewarmDone) {
      const gov = fogGovernor.step(dt, 1 / rawDt, true);
      if (Math.abs(gr.dprCap - gov.dprCap) > 0.01) gr.setDprCap(gov.dprCap);
    }

    if (combat) {
      const [dx, dy] = router.consumeMouse();
      lastLookDX = dx;
      lastLookDY = dy;
      const rfx = sim.relicEffects();
      const zoomSensScale = sim.spyglassOut ? rfx.spyglassSensScale : 1;

      frame.move.lookDX = dx;
      frame.move.lookDY = dy;
      frame.move.sens = BALANCE.player.mouseSens * zoomSensScale;
      frame.move.fwd = (router.isHeld("MOVE_FWD") ? 1 : 0) - (router.isHeld("MOVE_BACK") ? 1 : 0);
      frame.move.side = (router.isHeld("MOVE_RIGHT") ? 1 : 0) - (router.isHeld("MOVE_LEFT") ? 1 : 0);
      frame.move.sprint = router.isHeld("SPRINT");
      frame.move.ads = router.rmb && sim.player.activeSlot === SLOT.FIREARM;
      frame.move.busy = sim.player.wipeT > 0;
      frame.move.vault = false;
      frame.lmbPress = router.consumeLmbPress();
      frame.rmbPress = router.consumeRmbPress();
      frame.lmbHeld = router.lmb;
      frame.rmbHeld = router.rmb;
      frame.actionCount = router.drain(ACTIONS);

      sim.adsHeld = frame.move.ads;
      sim.mapHeld = router.isHeld("MAP");

      let wantPause = false;
      let wantAdmin = false;
      for (let i = 0; i < frame.actionCount; i++) {
        const a = ACTIONS[i];
        if (a === "PAUSE") wantPause = true;
        else if (a === "ADMIN") wantAdmin = true;
        else if (a === "VAULT") frame.move.vault = true;
      }

      if (wantAdmin) {
        frame.actionCount = 0;
        toggleAdmin();
      } else if (wantPause) {
        frame.actionCount = 0;
        pauseGame();
      } else {
        sim.paused = false;
        sim.step(dt, frame);
        frame.actionCount = 0;
        stepBattleRules(dt);

        enemyGunCd -= dt;
        if (enemyGunCd <= 0 && marengo.phase !== "CANON_FALL") {
          enemyGunCd = 9 + sim.rng.range(0, 5);
          const tx = sim.player.x + sim.rng.range(-12, 12);
          const tz = sim.player.z + sim.rng.range(-8, 8);
          const gx = tx - 10;
          const gz = tz + 70;
          sim.artillery.fire(gx, sim.hf.heightAt(gx, gz) + 1.2, gz, tx, tz, sim.hf, sim.events);
        }
      }
    } else if (inTent) {
      sim.paused = true;
      lastLookDX = 0;
      lastLookDY = 0;
      const nAct = router.drain(ACTIONS);
      for (let i = 0; i < nAct; i++) {
        const a = ACTIONS[i];
        if (a === "ADMIN") {
          toggleAdmin();
          break;
        }
        dilemma.handleAction(a, "TENT_DILEMMA");
      }
      dilemma.step(dt);
      watch.sync(dilemma);
      table.update(dt, false);
    } else {
      sim.paused = true;
      lastLookDX = 0;
      lastLookDY = 0;
      if (inMenu && table.root.visible) table.update(dt, false);
      const nAct = router.drain(ACTIONS);
      for (let i = 0; i < nAct; i++) {
        const a = ACTIONS[i];
        if (a === "ADMIN") toggleAdmin();
        else if (a === "PAUSE" && router.context === "PAUSED") {
          if (admin.isOpen) toggleAdmin(false);
          else if (pause.isOpen) enterCombat();
        }
      }
    }

    drainEvents(dt);

    // ---- camera: 1:400 Planning Table in Menu/Tent, else FPS eye + trauma / Smoke-Swoop
    const p = sim.player;
    if ((inTent || inMenu) && table.root.visible) {
      table.placeCamera(gr.camera);
      if (Math.abs(gr.camera.fov - 52) > 0.01) {
        gr.camera.fov = 52;
        gr.camera.updateProjectionMatrix();
      }
    } else {
      const pose = sim.cameraPose();
      const shake = pose.swooping ? { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 } : sim.cameraShakeAt(sim.time);
      gr.camera.position.set(pose.x + shake.x, pose.y + shake.y, pose.z + shake.z);
      gr.camera.rotation.set(pose.pitch + shake.pitch, pose.yaw + Math.PI + shake.yaw, shake.roll);
      const spyZoom = sim.relicEffects().spyglassZoom;
      const fovTarget = sim.spyglassOut ? (p.fov * 0.55) / spyZoom : p.fov;
      if (Math.abs(gr.camera.fov - fovTarget) > 0.01) {
        gr.camera.fov = fovTarget;
        gr.camera.updateProjectionMatrix();
      }
    }

    // ---- viewmodel
    const gun = sim.activeGun();
    recoilVis += (sim.recoil - recoilVis) * Math.min(1, dt * 22);
    sim.recoil = Math.max(0, sim.recoil - dt * 7);
    const mphase = sim.world.sMeleePhase[p.slot];
    const meleeDur = MELEE_PHASE_SEC[mphase] > 0 ? MELEE_PHASE_SEC[mphase] : 1;
    vmInput.slot = p.activeSlot;
    vmInput.weaponId = gun.id;
    vmInput.special = sim.special;
    vmInput.ads = sim.adsHeld && p.activeSlot === SLOT.FIREARM;
    vmInput.reloading = gun.active;
    vmInput.reloadStage = gun.stage;
    vmInput.reloadProgress = gun.active ? stageProgress(gun) : 0;
    vmInput.meleePhase = mphase;
    vmInput.meleeKind = sim.world.sMeleeKind[p.slot];
    vmInput.meleeProgress = Math.min(1, sim.world.sMeleeT[p.slot] / meleeDur);
    vmInput.wipeT = p.wipeT;
    vmInput.bob = p.bob;
    vmInput.speed = p.speed;
    vmInput.recoil = recoilVis;
    vmInput.frozen = p.hitStop > 0;
    vmInput.yawRate = -lastLookDX * 0.06;
    vmInput.pitchRate = -lastLookDY * 0.06;
    vmInput.mounted = p.mount === "MOUNTED";
    vm.root.visible = !p.dead && !inTent && !inMenu;
    vm.update(p.hitStop > 0 ? 0 : dt, vmInput);

    // ---- instanced batches (strictly read-only over SoA)
    soldiers.setHiddenSlot(p.dead ? -1 : p.slot);
    soldiers.update(sim.world);
    horses.update(sim.world);
    gibs.update(combat ? dt : 0, sim.hf);
    bursts.update(combat ? dt : 0);
    decals.update();
    propBatch.sync(sim.props);
    smokePool.update(combat ? dt : 0, sim.smoke);
    splatter.update(combat ? dt : 0);

    ENV.uTime.value = sim.time;
    gr.updateFrustum();
    gr.render();

    gibs.clearMarks();
    bursts.clearMarks();
    decals.clearMarks();
    smokePool.clearMarks();

    hud.update(
      dt,
      sim,
      combat
        ? {
            battleTitle: activeCfg.title,
            rank: campaign.rank,
            elapsedSec: battleElapsed,
            limitSec: activeCfg.durationLimitSec,
            tacks: liveTacks,
            continuousHoldSec,
            marengoSubtitle: activeCfg.id === "MARENGO" ? lastMarengoSub : null,
          }
        : undefined,
    );
    sim.endFrame();
  }

  const loop = (now: number): void => {
    tick(now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  return {
    gr,
    sim,
    assets,
    router,
    hud,
    bootWarning,
    pause,
    admin,
    watch,
    dispatch,
    mainMenu,
    skirmish,
    textbook,
    table,
    fogGovernor,
    phantoms,
    dilemma,
    marengo,
    campaign: () => campaign,
    prewarmDone: () => prewarmDone,
    vm,
    audio,
    gibs,
    decals,
    smoke: smokePool,
    splatter,
    dispose: () => {
      router.dispose();
      hud.dispose();
      bootWarning.dispose();
      pause.dispose();
      admin.dispose();
      watch.dispose();
      dispatch.dispose();
      mainMenu.dispose();
      skirmish.dispose();
      textbook.dispose();
      table.dispose();
      phantoms.dispose();
      terrain.dispose();
      gibs.dispose();
      bursts.dispose();
      decals.dispose();
      propBatch.dispose();
      smokePool.dispose();
      splatter.clear();
      vm.dispose();
      audio.dispose();
    },
  };
}
