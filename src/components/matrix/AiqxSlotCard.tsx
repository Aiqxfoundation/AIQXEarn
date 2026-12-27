import React, { FC } from 'react';
import {
  Lock,
  ArrowUpRight,
  Repeat,
  Users,
} from 'lucide-react';
import { MatrixLevelConfig } from '../../lib/referral-engine';

export interface SlotOccupant {
  position: number;
  userId: number;
  wallet: string;
  placementType: 'direct' | 'spillover_above' | 'spillover_below' | 'reinvest';
  rewardEarned: number;
  timestamp: string;
  txSignature: string;
}

export interface SlotCardData {
  completedCycles: number;
  currentCycle?: number;
  filledCount: number;
  partnersCount: number;
  totalEarned: number;
  occupants: SlotOccupant[];
}

interface AiqxSlotCardProps {
  config: MatrixLevelConfig;
  isUnlocked: boolean;
  isNextInLine: boolean;
  slotData?: SlotCardData;
  connected: boolean;
  onInspect: (level: number) => void;
  onActivate: (config: MatrixLevelConfig) => void;
}

export const AiqxSlotCard: FC<AiqxSlotCardProps> = ({
  config,
  isUnlocked,
  isNextInLine,
  slotData,
  connected,
  onInspect,
  onActivate,
}) => {
  const completedCycles = slotData?.completedCycles ?? 0;
  const partnersCount = slotData?.partnersCount ?? 0;
  const filledCount = slotData?.filledCount !== undefined
    ? Math.min(3, Math.max(0, slotData.filledCount))
    : 0;
  const totalEarned = slotData?.totalEarned ?? 0;

  return (
    <div
      onClick={() => onInspect(config.level)}
      className={`group relative rounded-2xl p-5 flex flex-col justify-between transition-colors cursor-pointer min-h-[260px] border overflow-hidden ${
        isUnlocked
          ? 'bg-[#11161E] border-[#F5A623]/35 hover:border-[#F5A623]/70'
          : isNextInLine
          ? 'bg-[#11161E] border-dashed border-[#F5A623]/50 hover:border-[#F5A623]'
          : 'bg-[#0D1117] border-[#1E2533] hover:border-[#2B3548]'
      }`}
    >
      {isUnlocked && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F5A623]/60 to-transparent"
        />
      )}

      {/* Header: Level | Package Fee */}
      <div className="flex items-center justify-between gap-2 pb-2">
        <span
          className={`text-lg font-bold tracking-tight ${
            isUnlocked ? 'text-white' : 'text-[#8B949E]'
          }`}
        >
          Lvl {config.level}
        </span>

        <div className="inline-flex items-center gap-1.5">
          <img
            src="/aiqx-logo.png"
            alt="AIQX"
            className={`w-4 h-4 rounded-full object-cover shrink-0 ${
              isUnlocked ? '' : 'opacity-50 grayscale'
            }`}
          />
          <span
            className={`text-sm font-mono tabular-nums font-bold ${
              isUnlocked ? 'text-[#F5A623]' : 'text-[#6E7681]'
            }`}
          >
            {config.totalPackageFee.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Center: 3 Clean Circular Matrix Nodes */}
      <div className="relative my-auto py-4 flex items-center justify-center">
        <div
          aria-hidden="true"
          className={`absolute left-1/2 -translate-x-1/2 w-[112px] h-px ${
            isUnlocked ? 'bg-[#2B3548]' : 'bg-[#1A2230]'
          }`}
        />
        <div className="relative z-10 flex items-center justify-center gap-4">
          {[1, 2, 3].map((spotIndex) => {
            const isFilled = isUnlocked && spotIndex <= filledCount;
            return (
              <div
                key={spotIndex}
                className={`w-9 h-9 rounded-full transition-all duration-200 flex items-center justify-center ${
                  isFilled
                    ? 'bg-[#F5A623] ring-4 ring-[#F5A623]/15'
                    : isUnlocked
                    ? 'bg-[#0B0E11] border border-[#2B3548]'
                    : 'bg-[#0B0E11] border border-[#1A2230]'
                }`}
              >
                {isFilled && (
                  <div className="w-2.5 h-2.5 rounded-full bg-[#0B0E11]/25" />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Metrics Row: Members · Recycles · Earned */}
      <div className="grid grid-cols-3 items-center pt-3 border-t border-[#1E2533] text-xs font-mono tabular-nums">
        <span
          className={`inline-flex items-center gap-1 ${
            isUnlocked ? 'text-white' : 'text-[#6E7681]'
          }`}
          title="Members"
        >
          <Users className="w-3.5 h-3.5 text-[#6E7681]" />
          <span className="font-semibold">{partnersCount}</span>
        </span>

        <span
          className={`inline-flex items-center justify-center gap-1 border-x border-[#1E2533] ${
            isUnlocked ? 'text-white' : 'text-[#6E7681]'
          }`}
          title="Recycles"
        >
          <Repeat className="w-3.5 h-3.5 text-[#6E7681]" />
          <span className="font-semibold">{completedCycles}</span>
        </span>

        <span
          className={`text-right font-semibold truncate ${
            isUnlocked ? 'text-emerald-400' : 'text-[#6E7681]'
          }`}
        >
          +{totalEarned.toLocaleString()}
        </span>
      </div>

      {/* Bottom Action */}
      <div className="pt-3">
        {isUnlocked ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInspect(config.level);
            }}
            className="w-full py-2 px-3 rounded-lg bg-[#171D27] hover:bg-[#1E2533] text-[#E6EDF3] text-xs font-semibold transition-colors flex items-center justify-center cursor-pointer"
          >
            Open
          </button>
        ) : isNextInLine ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onActivate(config);
            }}
            disabled={!connected}
            className="w-full py-2 px-3 rounded-lg bg-[#F5A623] hover:bg-[#e59917] disabled:opacity-50 text-[#0B0E11] text-xs font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer"
          >
            <span>Upgrade</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <div className="w-full py-2 px-3 rounded-lg bg-[#0B0E11] text-[#6E7681] text-xs font-medium flex items-center justify-center gap-1.5">
            <Lock className="w-3 h-3" />
            <span>Locked</span>
          </div>
        )}
      </div>
    </div>
  );
};
