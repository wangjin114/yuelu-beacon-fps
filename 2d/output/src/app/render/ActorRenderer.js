/**
 * Drawing routines ported from the draft, grouped into the renderer hierarchy
 * used by `StageRenderer`. Hand maintained: draw in world coordinates, the
 * stage renderer applies the camera transform once per frame.
 */
import { GROUND } from '../Constants.js';
import { BOSS_CADENCE, RIVER_LANES, RIVER_OVERLOAD, RIVER_PATTERN, RIVER_SWEEP_RANGE } from '../Data.js';
import { bound } from '../../../lib/game2d/math.js';
import { Painter } from './Painter.js';
const uprightPlayerPose = {
    head: [2, -43], shoulder: [0, -31], hip: [-1, -16],
    rearKnee: [-6, -9], rearBoot: [-8, -2], leadKnee: [6, -10], leadBoot: [7, -2], elbow: [6, -22]
};
const kneelingPlayerPose = {
    head: [9, -29], shoulder: [4, -21], hip: [-6, -12],
    rearKnee: [-16, -7], rearBoot: [-18, -2], leadKnee: [7, -7], leadBoot: [12, -2], elbow: [12, -11]
};
const pronePlayerPose = {
    head: [15, -12], shoulder: [6, -9], hip: [-11, -8],
    rearKnee: [-20, -6], rearBoot: [-28, -2], leadKnee: [-18, -5], leadBoot: [-24, -2], elbow: [11, -3]
};
const risingPlayerPose = {
    head: [5, -44], shoulder: [2, -32], hip: [-3, -19],
    rearKnee: [-10, -11], rearBoot: [-14, -7], leadKnee: [9, -15], leadBoot: [5, -9], elbow: [7, -23]
};
const fallingPlayerPose = {
    head: [2, -42], shoulder: [0, -30], hip: [-2, -16],
    rearKnee: [-8, -10], rearBoot: [-11, -4], leadKnee: [7, -10], leadBoot: [11, -3], elbow: [6, -21]
};
export class ActorRenderer extends Painter {
    constructor(game, view) {
        super(game, view);
    }
    badge(img, x, y, size, alternate) {
        this.block("#f7e7cb", x, y, size, size);
        if (img.complete && img.naturalWidth) {
            this.view.ctx.imageSmoothingEnabled = true;
            if (img === this.view.robotBadge)
                this.view.ctx.drawImage(img, 149, 149, 982, 982, x, y, size, size);
            else
                this.view.ctx.drawImage(img, x, y, size, size);
            this.view.ctx.imageSmoothingEnabled = false;
        }
        else {
            this.block(alternate, x + 2, y + 2, size - 4, size - 4);
            this.label(img === this.view.robotBadge ? "湖" : "中", x + size / 2, y + size * .78, size * .7, "#fae2bf");
        }
    }
    blendPlayerJoints(from, to, progress) {
        const result = {};
        for (const [name, [x, y]] of Object.entries(from)) {
            result[name] = [x + (to[name][0] - x) * progress, y + (to[name][1] - y) * progress];
        }
        return result;
    }
    playerJoints(pose) {
        const aerial = this.blendPlayerJoints(risingPlayerPose, fallingPlayerPose, pose.falling);
        const standing = this.blendPlayerJoints(uprightPlayerPose, aerial, pose.air);
        const strideWeight = .24 + .76 * Math.abs(pose.yaw);
        const groundedRun = pose.gait * (1 - pose.air) * strideWeight;
        const step = Math.sin(pose.cycle);
        const lift = Math.cos(pose.cycle);
        const compression = pose.landing * 28;
        standing.head[1] += Math.abs(step) * groundedRun + compression;
        standing.shoulder[1] += Math.abs(step) * groundedRun + compression;
        standing.hip[1] += compression * .7;
        standing.rearBoot[0] -= 11 * step * groundedRun;
        standing.leadBoot[0] += 11 * step * groundedRun;
        standing.rearKnee[0] -= 6 * step * groundedRun;
        standing.leadKnee[0] += 6 * step * groundedRun;
        standing.rearBoot[1] -= Math.max(0, -lift) * 5 * groundedRun;
        standing.leadBoot[1] -= Math.max(0, lift) * 5 * groundedRun;
        if (pose.prone <= .38)
            return this.blendPlayerJoints(standing, kneelingPlayerPose, pose.prone / .38);
        const low = this.blendPlayerJoints(kneelingPlayerPose, pronePlayerPose, (pose.prone - .38) / .62);
        const crawling = pose.gait * pose.prone * strideWeight;
        low.elbow[0] += step * crawling * 5;
        low.elbow[1] -= Math.max(0, lift) * crawling * 2;
        low.hip[0] -= step * crawling * 2;
        low.leadKnee[0] += step * crawling * 5;
        low.leadKnee[1] -= Math.max(0, lift) * crawling * 2;
        low.leadBoot[0] += step * crawling * 4;
        low.rearBoot[0] -= step * crawling * 4;
        return low;
    }
    turnedPlayerJoints(pose, yaw) {
        const profile = this.playerJoints(pose);
        const front = 1 - Math.abs(yaw);
        const folded = pose.prone;
        const frontX = { head: 0, shoulder: 0, hip: 0, rearKnee: -5, rearBoot: -7, leadKnee: 5, leadBoot: 7, elbow: 10 };
        const foldedX = { head: 0, shoulder: 0, hip: -5, rearKnee: -8, rearBoot: -15, leadKnee: 5, leadBoot: 11, elbow: 11 };
        for (const [part, joint] of Object.entries(profile)) {
            const centeredX = frontX[part] + (foldedX[part] - frontX[part]) * folded;
            joint[0] = joint[0] * yaw + centeredX * front;
        }
        const upright = 1 - folded;
        profile.shoulder[0] += yaw * 5 * upright;
        profile.hip[0] -= yaw * 4 * upright;
        profile.elbow[0] += yaw * 3 * upright;
        profile.head[0] += yaw * 2 * upright;
        const plant = front * (1 - pose.air) * upright;
        profile.head[1] += plant * 3.8;
        profile.shoulder[1] += plant * 5.0;
        profile.hip[1] += plant * 3.8;
        profile.rearBoot[1] += (-2 - profile.rearBoot[1]) * plant;
        profile.leadBoot[1] -= 3 * plant;
        profile.rearKnee[1] += 2 * plant;
        profile.leadKnee[1] += plant;
        profile.elbow[1] += 2.5 * plant;
        return profile;
    }
    pixelSegment(start, end, width, color) {
        const [x1, y1] = start;
        const [x2, y2] = end;
        const length = Math.hypot(x2 - x1, y2 - y1) || 1;
        const dx = (y2 - y1) * width / (2 * length);
        const dy = (x1 - x2) * width / (2 * length);
        this.polygon(color, [[x1 + dx, y1 + dy], [x2 + dx, y2 + dy], [x2 - dx, y2 - dy], [x1 - dx, y1 - dy]]);
    }
    drawPlayerHelmet([x, y], posture, yaw) {
        const crown = y + posture * 2;
        const visorWidth = 10 + 6 * (1 - Math.abs(yaw));
        const visorX = x + yaw * 4.6 - visorWidth / 2;
        this.polygon("#101b29", [[x - 11, crown + 4], [x - 11, crown - 5], [x - 6, crown - 10], [x + 6, crown - 10],
            [x + 11, crown - 5], [x + 11, crown + 4], [x + 6, crown + 9], [x - 6, crown + 9]]);
        this.block("#477488", x - 9, crown - 6, 18, 5);
        this.block("#659eb0", x - 5, crown - 8, 10, 3);
        this.block("#8cc8cc", x - 4, crown - 8, 8, 1);
        this.block("#2e485a", x - 8, crown, 16, 6);
        this.block("#182630", visorX - 1, crown - 4, visorWidth + 2, 7);
        this.block(this.game.highContrast ? "#ecfff0" : "#b8ffe3", visorX, crown - 3, visorWidth, 2);
        this.block("#589897", visorX + 2, crown - 1, visorWidth - 4, 2);
        this.block("#eead78", x - 9, crown + 2, 2.5 - yaw * .65, 3);
        this.block("#eead78", x + 6, crown + 2, 2.5 + yaw * .65, 3);
    }
    drawPlayerTorso(shoulder, hip, yaw, prone) {
        const [sx, sy] = shoulder;
        const [hx, hy] = hip;
        const span = Math.hypot(sx - hx, sy - hy) || 1;
        const acrossX = (hy - sy) / span;
        const acrossY = (sx - hx) / span;
        const front = 1 - Math.abs(yaw);
        const shoulderWidth = 8 + front * 4;
        const waistWidth = 5 + front * 2;
        const top = (offset) => [sx + acrossX * offset, sy + acrossY * offset];
        const belt = (offset) => [hx + acrossX * offset, hy + acrossY * offset];
        const packX = -10 * yaw;
        this.pixelSegment([sx + packX, sy - 3], [hx + packX, hy - 1], 10, "#1a2b38");
        this.block("#557686", sx + packX - 3, sy - 5, 6, 4);
        this.polygon("#132737", [top(-shoulderWidth - 1), top(shoulderWidth + 1), belt(waistWidth + 1), belt(-waistWidth - 1)]);
        this.polygon("#37627a", [top(-shoulderWidth + 1), top(shoulderWidth - 1), belt(waistWidth - 1), belt(-waistWidth + 1)]);
        const seam = yaw * 5;
        this.pixelSegment(top(seam), belt(seam * .62), 2.5, "#87c0c7");
        this.pixelSegment(belt(-waistWidth), belt(waistWidth), 4, "#1e3a4a");
        const badgeSize = Math.round(19 - prone * 7 + front * 2);
        this.drawPlayerBadge(sx + yaw * 4 * (1 - prone), sy + 6 - prone * 7, badgeSize);
    }
    drawPlayerBadge(x, y, size) {
        this.view.ctx.save();
        this.view.ctx.translate(Math.round(x), Math.round(y));
        this.view.ctx.beginPath();
        this.view.ctx.arc(0, 0, size * .49, 0, Math.PI * 2);
        this.view.ctx.fillStyle = "#e1eeeb";
        this.view.ctx.fill();
        this.view.ctx.clip();
        this.badge(this.view.schoolBadge, -size / 2, -size / 2, size, "#226a71");
        this.view.ctx.restore();
    }
    drawCrestShield(x, y, scale, flash = false) {
        this.view.ctx.save();
        this.view.ctx.translate(Math.round(x), Math.round(y));
        this.view.ctx.scale(scale, scale);
        this.polygon("#112632", [[-14, -14], [-10, -18], [10, -18], [14, -14], [13, 8], [6, 16], [0, 19], [-6, 16], [-13, 8]]);
        this.polygon(flash ? "#aeffe9" : "#80bac3", [[-11, -13], [-8, -15], [8, -15], [11, -13], [10, 7], [5, 13], [0, 16], [-5, 13], [-10, 7]]);
        this.polygon("#255275", [[-9, -12], [9, -12], [8, 6], [4, 11], [0, 13], [-4, 11], [-8, 6]]);
        this.block("#dbf4de", -7, -12, 14, 2);
        this.drawPlayerBadge(0, -2, 16);
        this.block("#e9b982", -2, 10, 4, 2);
        this.view.ctx.restore();
    }
    drawPlayerGear(x, y, angle, face, recoil, slash, idle, length) {
        this.view.ctx.save();
        this.view.ctx.translate(Math.round(x), Math.round(y));
        this.view.ctx.rotate(angle);
        this.view.ctx.scale(length, face);
        if (slash > 0) {
            const phase = 1 - slash / .20;
            this.view.ctx.rotate((phase - .45) * .85);
            this.view.ctx.globalAlpha *= bound(slash * 9, 0, 1);
            this.polygon("#308c8e", [[10, 9], [31, -17], [52, -25], [66, -21], [55, -15], [49, -17], [26, -7]]);
            this.polygon("#b4fff1", [[18, 6], [34, -14], [53, -22], [66, -21], [51, -16], [36, -11]]);
            this.block("#ffe7ad", 13, 0, 10, 5);
        }
        else {
            const kick = Math.round(-4 * recoil);
            const rocket = this.game.rocketArmed && !idle;
            const accent = this.game.specialArmed && !idle ? this.game.level.special.color : "#85cfc5";
            if (rocket) {
                this.block("#192736", 6 + kick, -7, 33, 13);
                this.block("#9a635e", 10 + kick, -5, 24, 8);
                this.block("#f4b475", 14 + kick, -5, 16, 3);
                this.block("#ffdcaa", 33 + kick, -6, 6, 10);
            }
            else {
                this.block("#101e2b", 7 + kick, -5, 31, 9);
                this.block("#375665", 10 + kick, -4, 23, 5);
                this.block(accent, 13 + kick, -4, 17, 2);
                this.block("#152632", 16 + kick, 3, 7, 5);
                this.block("#b4d9c9", 32 + kick, -2, 6, 3);
            }
            this.block("#e7ae7c", 10 + kick, 1, 6, 4);
            if (recoil > .35) {
                const tip = 38 + kick;
                this.polygon("#ffd27c", [[tip, -2], [tip + 9, -5], [tip + 16, 0], [tip + 7, 4], [tip, 2]]);
                this.block("#fff1cc", tip + 2, -1, 9, 2);
            }
        }
        this.view.ctx.restore();
    }
    drawPlayer(x, y, time, idle = false, remote) {
        // A remote pose is supplied by the network layer; the idle pose is the
        // constant used by the title and story illustrations.
        const pose = remote ?? (idle ? {
            yaw: 1, targetFace: 1, prone: 0, gait: 0, cycle: 0, air: 0, falling: 0, landing: 0, shield: 0
        } : this.game.player.animation);
        const portrait = idle || Boolean(remote);
        const { prone } = pose;
        const yaw = Math.sin(pose.yaw * Math.PI / 2);
        const front = 1 - Math.abs(yaw);
        const { head, shoulder, hip, rearKnee, rearBoot, leadKnee, leadBoot, elbow } = this.turnedPlayerJoints(pose, yaw);
        const slash = portrait ? 0 : this.game.player.slash;
        const recoil = portrait ? 0 : bound(this.game.player.recoil / .14, 0, 1);
        const aiming = !portrait && (this.game.input.aim.visible || this.game.input.aim.held);
        const trackingAim = aiming || slash > 0 || recoil > 0;
        let angle = portrait ? -.12 : -Math.acos(yaw);
        if (slash > 0)
            angle = this.game.player.slashAngle;
        else if (aiming)
            angle = this.game.player.angle;
        else if (recoil > 0)
            angle = this.game.player.fireAngle;
        const gearSide = Math.abs(Math.cos(angle)) > .18 ? Math.sign(Math.cos(angle)) : pose.targetFace;
        const gearLength = trackingAim ? 1 : 1 - front * (.55 + prone * .14);
        const hold = -26 + prone * 16;
        const attackWeight = bound(Math.max(recoil * 3, slash * 10), 0, 1);
        const gripY = portrait ? hold : hold + (this.game.player.muzzleY() - this.game.player.y - hold) * attackWeight;
        const reach = (slash ? 15 : 13 - recoil * 3) * gearLength;
        const grip = [Math.cos(angle) * reach, gripY + Math.sin(angle) * reach];
        this.view.ctx.save();
        if (!portrait && this.game.player.invincible > 0 && !this.view.reduceMotion.matches)
            this.view.ctx.globalAlpha *= .74 + (1 + Math.sin(time * 18)) * .13;
        this.block("#10202684", x - 15 - prone * (12 + yaw * 4), y - 3, 29 + prone * 24, 3);
        this.view.ctx.save();
        this.view.ctx.translate(Math.round(x), Math.round(y));
        this.pixelSegment(hip, rearKnee, 9, "#182735");
        this.pixelSegment(rearKnee, rearBoot, 8, "#273f50");
        this.block("#101c27", rearBoot[0] - 5 + yaw, rearBoot[1] - 3, 10, 5);
        this.drawPlayerTorso(shoulder, hip, yaw, prone);
        this.pixelSegment(hip, leadKnee, 9, "#355469");
        this.pixelSegment(leadKnee, leadBoot, 8, "#426a7b");
        this.block("#6da1aa", leadKnee[0] - 2, leadKnee[1] - 3, 5, 4);
        this.block("#152735", leadBoot[0] - 5.5 + yaw * 1.5, leadBoot[1] - 3, 11, 5);
        this.block("#7da5a5", leadBoot[0] - 2 + yaw * 5, leadBoot[1] - 2, 5, 1);
        this.pixelSegment(shoulder, elbow, 8, "#203c4c");
        this.pixelSegment(elbow, grip, 7, "#587d8c");
        this.block("#84b5b7", elbow[0] - 2, elbow[1] - 2, 4, 3);
        this.view.ctx.restore();
        this.drawPlayerGear(x, y + gripY, angle, gearSide, recoil, slash, idle, gearLength);
        this.view.ctx.translate(Math.round(x), Math.round(y));
        this.drawPlayerHelmet(head, prone, yaw);
        if (!portrait && pose.shield > 0) {
            const shieldX = yaw * (8 + pose.shield * 11);
            const shieldY = -17 + prone * 6 - pose.shield * 4;
            const scale = (.78 + pose.shield * .26) * (1 - prone * .28);
            const flash = this.game.guardTime > 0 && (this.view.reduceMotion.matches || this.game.guardTime > .19 || Math.sin(time * 30) > 0);
            this.drawCrestShield(shieldX, shieldY, scale, flash);
        }
        this.view.ctx.restore();
    }
    drawLowWarning(enemy, x) {
        const target = enemy.lowAim;
        if (!target)
            return;
        const y = enemy.y;
        const dx = target.x - enemy.x;
        const dy = target.y - y;
        const count = Math.max(2, Math.ceil(Math.hypot(dx, dy) / 17));
        for (let i = 1; i < count; i++) {
            const fraction = i / count;
            this.block("#ffc57a9c", x + dx * fraction, y + dy * fraction, 4, 2);
        }
        this.block("#ffb86f", x + dx - 8, target.y, 5, 2);
        this.block("#ffb86f", x + dx + 3, target.y, 5, 2);
        this.block("#fff1bf", x - 5, y - 3, 10, 6);
    }
    drawSpecialBoss(enemy, x, time) {
        if (this.game.levelIndex === 1)
            return this.drawRefineryBoss(enemy, x, time);
        if (this.game.levelIndex === 3)
            return this.drawRiverBoss(enemy, x, time);
        const y = enemy.y;
        const exposed = enemy.phase === "exposed";
        const alert = enemy.phase === "warning" || enemy.phase === "volley";
        const signal = alert && Math.sin(time * 10) > 0 ? "#ffe29b" : "#e27b68";
        this.polygon("#37405a", [[x - 72, y - 10], [x - 44, y - 26], [x + 44, y - 26], [x + 72, y - 10], [x + 42, y + 17], [x - 42, y + 17]]);
        this.polygon("#6d7897", [[x - 53, y - 16], [x - 23, y - 34], [x + 23, y - 34], [x + 53, y - 16], [x + 28, y + 11], [x - 28, y + 11]]);
        for (const side of [-1, 1]) {
            const rotor = x + side * 54;
            this.block("#2a3447", rotor - 17, y - 17, 34, 5);
            this.block("#a4bdcc", rotor - 16 + Math.sin(time * 30) * 5, y - 19, 32, 3);
            this.block(signal, rotor - 7, y - 8, 14, 4);
        }
        this.badge(this.view.robotBadge, x - 37, y - 17, 19, "#a72d39");
        this.block(exposed ? "#a5f5e1" : "#574451", x - 15, y - 9, 30, 17);
        if (exposed)
            this.block("#effff0", x - 6, y - 5, 12, 9);
        else
            this.block("#7ebdd3", x - 3, y + 17, 6, 4);
        if (enemy.hit > 0)
            this.block("#e9ffe7", x - 6, y - 3, 12, 6);
        this.block("#1b272e", x - 58, y - 58, 116, 8);
        this.block(exposed ? "#a8eed0" : "#f1ad77", x - 56, y - 56, 112 * enemy.hp / enemy.maxHp, 4);
        this.label(this.game.level.cadence?.name ?? BOSS_CADENCE[this.game.levelIndex]?.name ?? "重型核心", x, y - 66, 13, "#fff0cb");
        this.drawLowWarning(enemy, x);
    }
    drawRefineryBoss(enemy, x, time) {
        const y = enemy.y;
        const exposed = enemy.phase === "exposed";
        const sweeping = enemy.phase === "sweep";
        const warning = enemy.phase === "warning";
        const downtime = this.game.level.cadence?.downtime ?? BOSS_CADENCE[1].downtime;
        const reach = sweeping ? 30 * Math.sin(Math.min(1, enemy.clock / downtime) * Math.PI) : 0;
        this.polygon("#261c2b", [[x - 49, y - 25], [x - 27, y - 42], [x + 27, y - 42], [x + 49, y - 25], [x + 37, y + 33], [x - 37, y + 33]]);
        this.block(enemy.hit > 0 ? "#fbe5c1" : "#d37b4e", x - 28, y - 37, 56, 5);
        for (const side of [-1, 1]) {
            const shoulder = x + side * 44;
            const claw = shoulder + side * reach;
            this.polygon("#493343", [[x + side * 30, y - 14], [shoulder, y - 19], [claw + side * 16, y + 5],
                [claw + side * 16, y + 23], [shoulder, y + 15], [x + side * 31, y + 11]]);
            this.block("#ba654d", Math.min(shoulder, claw) - 7, y - 9, Math.abs(claw - shoulder) + 14, 5);
            this.block("#20242f", shoulder - 8, y + 25, 16, 25);
            this.block("#836151", shoulder - 13, y + 48, 26, 6);
            this.badge(this.view.robotBadge, shoulder - 10, y - 28, 20, "#a72d39");
            this.block(warning && Math.sin(time * 12) > 0 ? "#ffe3a1" : "#bd6251", claw - 5, y + 12, 10, 4);
        }
        this.block("#171f2c", x - 19, y - 18, 38, 36);
        this.block(exposed ? "#9ff7d8" : "#894f46", x - 14, y - 9, 28, 18);
        if (exposed)
            this.block("#f1fff0", x - 6, y - 4, 12, 8);
        if (warning)
            this.block("#ffac6c78", x - 113, GROUND - 3, 226, 3);
        this.drawLateBossStatus(enemy, x, exposed, this.game.level.cadence?.name ?? "回收巨臂");
    }
    drawRiverBoss(enemy, x, time) {
        const y = enemy.y;
        const exposed = enemy.phase === "exposed";
        const pattern = enemy.overload ? RIVER_OVERLOAD : RIVER_PATTERN;
        const pendingTowers = new Set();
        if (enemy.phase === "warning" || enemy.phase === "volley") {
            for (const [offset, lane] of pattern.attacks.slice(enemy.volley)) {
                const remaining = offset - enemy.clock + (enemy.phase === "warning" ? pattern.warning : 0);
                if (remaining > .78)
                    continue;
                const { side, height, color } = RIVER_LANES[lane];
                pendingTowers.add(side);
                const from = x + side * 43 + enemy.direction * 12;
                const to = from + enemy.direction * RIVER_SWEEP_RANGE;
                this.view.ctx.save();
                this.view.ctx.globalAlpha = remaining < .28 ? .86 : .52;
                for (let mark = Math.max(0, Math.min(from, to)); mark < Math.min(this.game.width, Math.max(from, to)); mark += 19) {
                    this.block(this.game.highContrast ? "#fff8ce" : color, mark, height - 1, 10, 3);
                }
                this.view.ctx.restore();
            }
        }
        this.block("#172431", x - 71, y + 37, 142, 17);
        for (const lane of ["lower", "upper"]) {
            const { side, color } = RIVER_LANES[lane];
            const tower = x + side * 43;
            this.polygon("#293b4c", [[tower - 22, y + 38], [tower - 19, y - 29], [tower - 12, y - 44], [tower + 12, y - 44],
                [tower + 19, y - 29], [tower + 22, y + 38]]);
            this.block(color, tower - 12, y - 44, 24, 4);
            this.block("#132231", tower - 13, y - 22, 26, 43);
            this.badge(this.view.robotBadge, tower - 10, y - 11, 20, "#a72d39");
            const cooling = exposed && lane === (enemy.overload ? "upper" : "lower");
            const firedLane = RIVER_LANES[enemy.shotLane];
            const firing = firedLane?.side === side && enemy.recoil > 0;
            const lamp = firing || pendingTowers.has(side) ? "#fff7c7" : cooling ? "#9bffe5" : color;
            this.block(lamp, tower - 10, y - 30, 20, 6);
            if (firing) {
                const kick = this.view.reduceMotion.matches ? 0 : enemy.recoil * 36;
                const nozzleX = tower - enemy.direction * kick;
                const shotY = firedLane.height;
                this.block("#383741", nozzleX - 9, shotY - 4, 18, 8);
                this.block(firedLane.color, nozzleX - 7, shotY - 2, 14, 4);
                if (enemy.recoil > .07) {
                    this.polygon("#fff8d7", [[nozzleX, shotY - 4], [nozzleX + enemy.direction * 19, shotY], [nozzleX, shotY + 4]]);
                }
            }
            if (cooling) {
                for (let vent = 0; vent < 3; vent++) {
                    const rise = (enemy.clock * 32 + vent * 10) % 30;
                    this.block("#abefd9", tower - 7 + vent * 5, y - 48 - rise, 3, 5);
                }
            }
        }
        this.block("#253243", x - 25, y - 24, 50, 63);
        this.block("#141d28", x - 18, y - 15, 36, 32);
        this.polygon(exposed ? "#9bffe5" : enemy.overload ? "#e38b81" : "#68818b", [[x, y - 12], [x + 13, y], [x, y + 12], [x - 13, y]]);
        if (exposed)
            this.block("#f4fff3", x - 5, y - 4, 10, 8);
        this.drawLateBossStatus(enemy, x, exposed, enemy.overload ? "双塔守卫 · 潮汐过载" : "双塔守卫");
    }
    drawBridgeWarden(enemy, x, time) {
        const y = enemy.y;
        const open = enemy.phase === "exposed";
        const scanning = enemy.phase === "warning";
        const deploy = enemy.attackKind === "orbs";
        const light = open ? "#adffe3" : scanning ? (deploy ? "#d6adff" : "#ffd084") : "#83c9e6";
        const tilt = this.view.reduceMotion.matches || open ? 0 : scanning ? .11 * bound(enemy.clock / .78, 0, 1)
            : enemy.recoil > 0 ? -.12 * (enemy.recoil / .14) : .028 * Math.sin(time * 4);
        this.view.ctx.save();
        this.view.ctx.translate(x, y);
        this.view.ctx.rotate(tilt * Math.sign((enemy.attackTarget?.x ?? enemy.x + 1) - enemy.x));
        this.view.ctx.translate(-x, -y);
        this.polygon("#243851", [[x - 57, y + 2], [x - 43, y - 13], [x - 28, y - 12], [x - 17, y - 27],
            [x + 19, y - 27], [x + 29, y - 12], [x + 45, y - 13], [x + 57, y + 2], [x + 37, y + 15], [x - 39, y + 15]]);
        for (const side of [-1, 1]) {
            const wing = x + side * 40;
            this.block("#435d74", wing - 13, y - 17, 26, 5);
            this.block(scanning ? "#ffc881" : "#93c5d7", wing - 13 + 3 * Math.sin(time * 21), y - 21, 24, 3);
            this.block("#162832", wing - 11, y + 4, 22, 8);
            if (!open)
                this.block("#77c2dd", wing - 5, y + 14, 10, 3 + Math.sin(time * 16) * 2);
        }
        this.block("#152635", x - 19, y - 13, 38, 28);
        this.polygon(light, [[x, y - 12], [x + 14, y + 7], [x - 14, y + 7]]);
        if (open)
            this.block("#effff1", x - 4, y - 2, 8, 6);
        this.badge(this.view.robotBadge, x + 18, y - 11, 12, "#a72d39");
        this.view.ctx.restore();
        this.drawLateBossStatus(enemy, x, open, "涡翼巡卫");
    }
    drawEnergyOrb(orb) {
        const x = orb.x;
        const y = orb.y;
        if (x < -24 || x > this.game.width + 24)
            return;
        const charging = orb.target && !orb.launched;
        if (charging) {
            const dx = orb.target.x - orb.x;
            const dy = orb.target.y - y;
            const distance = Math.hypot(dx, dy);
            for (let step = 17; step < distance; step += 16) {
                this.block("#ffb380bb", x + dx * step / distance - 2, y + dy * step / distance - 2, 4, 4);
            }
            const mark = orb.target.x;
            this.block("#ffb380", mark - 7, orb.target.y - 1, 14, 2);
            this.block("#ffb380", mark - 1, orb.target.y - 7, 2, 14);
        }
        const glow = this.game.highContrast ? "#fff4ae" : orb.launched ? "#ffa68d" : charging ? "#ffd08d" : "#c5a3ff";
        if (orb.launched) {
            this.block("#ff987b88", x - orb.vx * .041 - 4, y - orb.vy * .041 - 4, 8, 8);
        }
        this.polygon("#261c3f", [[x - 15, y], [x - 9, y - 10], [x, y - 15], [x + 9, y - 10], [x + 15, y], [x + 9, y + 10], [x, y + 15], [x - 9, y + 10]]);
        this.polygon(glow, [[x - 11, y], [x, y - 11], [x + 11, y], [x, y + 11]]);
        this.block("#fff7ed", x - 3, y - 4, 6, 8);
        if (charging && Math.sin(orb.age * 35) > 0) {
            this.block(glow, x - 18, y - 1, 6, 2);
            this.block(glow, x + 12, y - 1, 6, 2);
        }
    }
    drawLateBossStatus(enemy, x, exposed, name) {
        const y = enemy.y - 61;
        this.block("#131e2c", x - 62, y, 124, 8);
        this.block(exposed ? "#aaffd9" : "#ffc188", x - 60, y + 2, 120 * enemy.hp / enemy.maxHp, 4);
        this.label(name, x, y - 7, 14, "#fff0d1");
        this.drawLowWarning(enemy, x);
    }
    drawEnemy(enemy, x, time) {
        const y = enemy.y;
        const hit = enemy.hit > 0;
        if (enemy.type === "target") {
            this.block("#b2895d", x - 3, y, 6, 22);
            this.block("#a66c53", x - 15, y - 17, 30, 30);
            this.block(hit ? "#e9ffe1" : "#e6bd80", x - 11, y - 13, 22, 22);
            this.block("#8b5545", x - 5, y - 7, 10, 10);
            return;
        }
        if (enemy.type === "warden") {
            this.drawBridgeWarden(enemy, x, time);
            return;
        }
        if (enemy.type === "boss") {
            if (this.game.levelIndex) {
                this.drawSpecialBoss(enemy, x, time);
                return;
            }
            const exposed = enemy.phase === "exposed";
            const warning = enemy.phase === "warning" && Math.floor(time * 15) % 2 === 0;
            const tread = enemy.phase === "charge" ? Math.floor(time * 33) % 11 : 1;
            this.block("#1b252d", x - 55, y + 27, 110, 27);
            for (let i = 0; i < 9; i++)
                this.block("#556064", x - 53 + tread + i * 11, y + 39, 7, 8);
            this.block("#592b37", x - 49, y - 30, 98, 62);
            this.block(hit ? "#ffdbcb" : "#cc5b54", x - 45, y - 29, 90, 13);
            this.block("#89413f", x - 43, y - 12, 86, 36);
            this.block("#182926", x - 19, y - 28, 38, 53);
            this.block(warning ? "#ff754e" : "#b9916d", x - 6, y - 39, 12, 8);
            this.block(exposed ? "#e5f9be" : "#907854", x - 11, y - 6, 22, 15);
            this.block(exposed ? "#b0ffda" : "#504d46", x - 7, y - 3, 14, 9);
            this.badge(this.view.robotBadge, x - 49, y - 14, 29, "#a72d39");
            this.badge(this.view.robotBadge, x + 20, y - 14, 29, "#a72d39");
            this.label("湖大", x, y - 11, 14, "#ffe9c4");
            if (enemy.phase !== "idle" || enemy.hp !== enemy.maxHp) {
                this.block("#1b272e", x - 54, y - 58, 108, 8);
                this.block(exposed ? "#a8eed0" : "#f1ad77", x - 52, y - 56, 104 * enemy.hp / enemy.maxHp, 4);
                this.label("履带破门机", x, y - 66, 13, "#fff0cb");
            }
            this.drawLowWarning(enemy, x);
            return;
        }
        this.drawPatrolRobot(enemy, x, time);
        this.drawLowWarning(enemy, x);
    }
    drawRobotLeg(x, y, offset, lift, color) {
        const hip = [x * .76, y + 4];
        const foot = [x + offset, 20 - lift];
        const knee = [x + offset * .56, (y + foot[1]) * .5 + 2];
        this.pixelSegment(hip, knee, 9, "#202634");
        this.pixelSegment(knee, foot, 7, color);
        this.block("#a18272", knee[0] - 2, knee[1] - 2, 4, 3);
        this.block("#1b232c", foot[0] - 7, foot[1] - 2, 13, 4);
    }
    drawPatrolRobot(enemy, x, time) {
        const airborne = enemy.type === "drone";
        const cycle = enemy.gait ?? time * 8 + enemy.origin;
        const alert = this.view.reduceMotion.matches ? (enemy.alert > .25 ? 1 : 0) : enemy.alert ?? 0;
        const firing = enemy.recoil > 0;
        const kick = firing ? enemy.recoil / .14 * 4 : 0;
        const aim = firing ? enemy.shotAngle : enemy.aimAngle ?? Math.PI;
        const bob = airborne ? 0 : this.view.reduceMotion.matches ? 0 : Math.abs(Math.sin(cycle)) * -2 + alert * 2;
        this.view.ctx.save();
        this.view.ctx.translate(Math.round(x), Math.round(enemy.y));
        if (airborne) {
            this.view.ctx.rotate(this.view.reduceMotion.matches ? 0 : (enemy.bank ?? 0) * (1 - alert * .55));
            for (const side of [-1, 1]) {
                const wing = side * 24;
                this.block("#273441", Math.min(side * 12, wing) - 4, -9, 21, 6);
                this.block("#a07b73", wing - 4, -16, 8, 10);
                const blade = this.view.reduceMotion.matches ? 16 : 9 + Math.abs(Math.cos(time * 24 + side)) * 17;
                this.block("#b5b5a0", wing - blade / 2, -17, blade, 3);
                const exhaust = this.view.reduceMotion.matches ? 3 : 3 + Math.abs(Math.sin(time * 18 + side)) * 7;
                this.block("#f19d73ad", wing - 3, 6, 6, exhaust + alert * 3);
                this.block("#e0c897", wing - 5, 4, 10, 3);
            }
            this.polygon("#472b38", [[-25, -5], [-17, -14], [16, -14], [25, -6], [21, 7], [9, 12], [-12, 12], [-22, 7]]);
        }
        else {
            const run = this.view.reduceMotion.matches ? 0 : Math.sin(cycle);
            const lift = this.view.reduceMotion.matches ? 0 : Math.cos(cycle);
            this.drawRobotLeg(-11, bob, -run * 7, Math.max(0, -lift) * 5, "#536170");
            this.drawRobotLeg(11, bob, run * 7, Math.max(0, lift) * 5, "#6f7781");
            this.polygon("#492934", [[-24, -10 + bob], [-18, -17 + bob], [19, -17 + bob], [24, -11 + bob],
                [22, 8 + bob], [13, 13 + bob], [-15, 13 + bob], [-23, 7 + bob]]);
        }
        this.block(enemy.hit > 0 ? "#ffe7d1" : "#bf574e", -19, -12 + bob, 38, 4);
        this.block("#733741", -18, -6 + bob, 35, 15);
        this.badge(this.view.robotBadge, -19, -6 + bob, 14, "#a72d39");
        this.label("湖大", 8, 5 + bob, 12, "#fff0d1");
        this.block(alert > .33 ? "#ffe39e" : "#bc6c65", 8, -13 + bob, 9 + alert * 4, 3);
        this.view.ctx.translate(0, bob + (airborne ? 6 : 0));
        this.view.ctx.rotate(aim);
        this.block("#222632", 14 - kick, -4, 15, 8);
        this.block(alert > .33 ? "#ffc891" : "#9a7777", 17 - kick, -3, 8, 3);
        if (firing && kick > 1.4) {
            this.polygon("#ffb87c", [[27 - kick, -4], [39 - kick, 0], [27 - kick, 4]]);
            this.block("#fff4cc", 27 - kick, -1, 7, 2);
        }
        this.view.ctx.restore();
    }
    drawBlast(x) {
        const t = this.game.endingTime;
        const y = GROUND - 68;
        if (t < .52) {
            const radius = 28 + 186 * t;
            this.view.ctx.globalAlpha = 1 - t / .52;
            this.polygon("#ffb568", [[x - radius, y], [x - radius * .72, y - radius * .62], [x, y - radius], [x + radius * .63, y - radius * .63], [x + radius, y], [x + radius * .60, y + radius * .55], [x, y + radius * .76], [x - radius * .65, y + radius * .55]]);
            this.block("#fff4bd", x - radius * .33, y - radius * .31, radius * .65, radius * .54);
            this.view.ctx.globalAlpha = 1;
        }
        if (t < 1.45) {
            this.view.ctx.globalAlpha = .65 * (1 - t / 1.45);
            for (let i = 0; i < 10; i++) {
                const spread = i - 4.5;
                const w = 16 + this.seeded(i + 7) * 27;
                const px = x + spread * (11 + 11 * t);
                const py = GROUND - 29 - t * (24 + this.seeded(i) * 63);
                this.block(i % 2 ? "#a29a89" : "#655c5c", px - w / 2, py, w, w * .72);
            }
            this.view.ctx.globalAlpha = 1;
        }
    }
    drawRocketPickup(x, y, time) {
        const bob = Math.sin(time * 3.7) * 4;
        this.view.ctx.save();
        this.view.ctx.translate(Math.round(x), Math.round(y + bob));
        this.block("#61363885", -22, -16, 45, 32);
        this.block("#251c2c", -18, -11, 36, 22);
        this.block("#ffd17b", -18, -11, 36, 3);
        this.block("#f4a564", -12, -4, 21, 8);
        this.block("#faf1bd", 9, -6, 5, 11);
        this.block("#e5bc82", -9, 5, 5, 4);
        this.view.ctx.restore();
        this.label("火箭筒 ×1", x, y - 19 + bob, 14, "#ffdd9a");
    }
    drawRocketBurst(blast) {
        const x = blast.x;
        const y = blast.y;
        const fade = bound(blast.life / .55, 0, 1);
        const radius = blast.radius * (1 - fade * .68);
        this.view.ctx.save();
        this.view.ctx.globalAlpha = fade * .49;
        this.view.ctx.fillStyle = "#ff9f5c";
        this.view.ctx.beginPath();
        this.view.ctx.arc(x, y, radius, 0, Math.PI * 2);
        this.view.ctx.fill();
        this.view.ctx.globalAlpha = fade * .92;
        this.view.ctx.strokeStyle = "#ffda8e";
        this.view.ctx.lineWidth = 3;
        this.view.ctx.stroke();
        if (fade > .52) {
            this.view.ctx.globalAlpha = (fade - .52) * 1.6;
            this.polygon("#fff1be", [[x, y - radius * .69], [x + radius * .56, y - radius * .15],
                [x + radius * .26, y + radius * .4], [x - radius * .24, y + radius * .47],
                [x - radius * .51, y - radius * .15]]);
        }
        this.view.ctx.restore();
    }
}
