/**
 * ============================================================================
 * FILE: ppoNetwork.ts
 * MỤC ĐÍCH: Kiến trúc Mạng Nơ-ron (Actor & Critic MLP) thuần TypeScript hỗ trợ
 *           mini-batch gradient accumulation, Adam Optimizer và Global L2 Gradient Clipping
 *           phục vụ thuật toán PPO (Thuật toán 2 - Kiểm chứng GitHub).
 * ============================================================================
 */

import { LayerWeights } from './neuralNetwork';

export interface LayerForwardCache {
  input: number[];
  z: number[];
}

function createZeroMatrix(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
}

export class PPODenseLayer {
  public readonly inDim: number;
  public readonly outDim: number;
  public readonly isOutput: boolean;
  public weights: number[][];
  public biases: number[];

  // Gradient accumulators cho mini-batch
  private accGradW: number[][];
  private accGradB: number[];

  // Adam optimizer moments
  private mW: number[][];
  private vW: number[][];
  private mB: number[];
  private vB: number[];
  private t: number = 0;

  constructor(inDim: number, outDim: number, isOutput = false) {
    this.inDim = inDim;
    this.outDim = outDim;
    this.isOutput = isOutput;

    const scale = isOutput
      ? Math.sqrt(1.0 / (inDim + outDim)) * 0.5
      : Math.sqrt(2.0 / inDim);

    this.weights = Array.from({ length: inDim }, () =>
      Array.from({ length: outDim }, () => (Math.random() * 2 - 1) * scale)
    );
    this.biases = new Array<number>(outDim).fill(0);

    this.accGradW = createZeroMatrix(inDim, outDim);
    this.accGradB = new Array<number>(outDim).fill(0);

    this.mW = createZeroMatrix(inDim, outDim);
    this.vW = createZeroMatrix(inDim, outDim);
    this.mB = new Array<number>(outDim).fill(0);
    this.vB = new Array<number>(outDim).fill(0);
  }

  public forward(input: number[]): { output: number[]; cache: LayerForwardCache } {
    const z = new Array<number>(this.outDim).fill(0);
    const inputCopy = input.slice(0, this.inDim);
    while (inputCopy.length < this.inDim) {
      inputCopy.push(0);
    }

    for (let j = 0; j < this.outDim; j++) {
      let sum = this.biases[j] ?? 0;
      for (let i = 0; i < this.inDim; i++) {
        const wRow = this.weights[i];
        sum += (inputCopy[i] ?? 0) * (wRow?.[j] ?? 0);
      }
      z[j] = sum;
    }

    const output = this.isOutput
      ? [...z]
      : z.map((v) => (v > 0 ? v : 0.01 * v));

    return {
      output,
      cache: {
        input: inputCopy,
        z,
      },
    };
  }

  public zeroGrad(): void {
    for (let i = 0; i < this.inDim; i++) {
      const row = this.accGradW[i];
      if (row) {
        row.fill(0);
      }
    }
    this.accGradB.fill(0);
  }

  public accumulateBackward(gradOutput: number[], cache: LayerForwardCache): number[] {
    const dZ = new Array<number>(this.outDim).fill(0);
    for (let j = 0; j < this.outDim; j++) {
      const gOut = gradOutput[j] ?? 0;
      if (this.isOutput) {
        dZ[j] = gOut;
      } else {
        const zVal = cache.z[j] ?? 0;
        dZ[j] = zVal > 0 ? gOut : 0.01 * gOut;
      }
    }

    const gradInput = new Array<number>(this.inDim).fill(0);
    for (let i = 0; i < this.inDim; i++) {
      let sum = 0;
      const wRow = this.weights[i];
      const accRow = this.accGradW[i];
      const xVal = cache.input[i] ?? 0;
      for (let j = 0; j < this.outDim; j++) {
        const dzVal = dZ[j] ?? 0;
        sum += dzVal * (wRow?.[j] ?? 0);
        if (accRow) {
          accRow[j] = (accRow[j] ?? 0) + xVal * dzVal;
        }
      }
      gradInput[i] = sum;
    }

    for (let j = 0; j < this.outDim; j++) {
      this.accGradB[j] = (this.accGradB[j] ?? 0) + (dZ[j] ?? 0);
    }

    return gradInput;
  }

  public getGradSquaredNorm(batchSize: number): number {
    const invBatch = 1.0 / Math.max(1, batchSize);
    let sqNorm = 0;

    for (let j = 0; j < this.outDim; j++) {
      const gb = (this.accGradB[j] ?? 0) * invBatch;
      sqNorm += gb * gb;
    }

    for (let i = 0; i < this.inDim; i++) {
      const accRow = this.accGradW[i];
      if (!accRow) continue;
      for (let j = 0; j < this.outDim; j++) {
        const gw = (accRow[j] ?? 0) * invBatch;
        sqNorm += gw * gw;
      }
    }

    return sqNorm;
  }

  public applyAdamStep(lr: number, gradScale: number): void {
    this.t += 1;
    const beta1 = 0.9;
    const beta2 = 0.999;
    const eps = 1e-8;
    const biasCorr1 = 1 - Math.pow(beta1, this.t);
    const biasCorr2 = 1 - Math.pow(beta2, this.t);

    for (let j = 0; j < this.outDim; j++) {
      const gradB = (this.accGradB[j] ?? 0) * gradScale;
      const mBVal = beta1 * (this.mB[j] ?? 0) + (1 - beta1) * gradB;
      const vBVal = beta2 * (this.vB[j] ?? 0) + (1 - beta2) * gradB * gradB;
      this.mB[j] = mBVal;
      this.vB[j] = vBVal;
      const mHatB = mBVal / biasCorr1;
      const vHatB = vBVal / biasCorr2;
      this.biases[j] = (this.biases[j] ?? 0) - (lr * mHatB) / (Math.sqrt(vHatB) + eps);
    }

    for (let i = 0; i < this.inDim; i++) {
      const wRow = this.weights[i];
      const accRow = this.accGradW[i];
      const mRow = this.mW[i];
      const vRow = this.vW[i];
      if (!wRow || !accRow || !mRow || !vRow) continue;

      for (let j = 0; j < this.outDim; j++) {
        const gradW = (accRow[j] ?? 0) * gradScale;
        const mWVal = beta1 * (mRow[j] ?? 0) + (1 - beta1) * gradW;
        const vWVal = beta2 * (vRow[j] ?? 0) + (1 - beta2) * gradW * gradW;
        mRow[j] = mWVal;
        vRow[j] = vWVal;
        const mHatW = mWVal / biasCorr1;
        const vHatW = vWVal / biasCorr2;
        wRow[j] = (wRow[j] ?? 0) - (lr * mHatW) / (Math.sqrt(vHatW) + eps);
      }
    }
  }

  public getWeights(): LayerWeights {
    return {
      weights: this.weights.map((row) => [...row]),
      biases: [...this.biases],
    };
  }

  public setWeights(w: LayerWeights): void {
    if (w.weights.length !== this.inDim || w.biases.length !== this.outDim) {
      throw new Error(
        `Kích thước trọng số layer không khớp: kỳ vọng [${this.inDim}, ${this.outDim}], nhận [${w.weights.length}, ${w.biases.length}]`
      );
    }
    this.weights = w.weights.map((row) => [...row]);
    this.biases = [...w.biases];

    // Reset Adam optimizer state khi nạp trọng số mới
    this.t = 0;
    this.mW = createZeroMatrix(this.inDim, this.outDim);
    this.vW = createZeroMatrix(this.inDim, this.outDim);
    this.mB = new Array<number>(this.outDim).fill(0);
    this.vB = new Array<number>(this.outDim).fill(0);
    this.zeroGrad();
  }
}

export class PPOFeedForwardNet {
  public readonly layers: PPODenseLayer[] = [];

  constructor(
    public readonly inputDim: number,
    public readonly hiddenDims: number[],
    public readonly outputDim: number
  ) {
    const dims = [inputDim, ...hiddenDims, outputDim];
    for (let i = 0; i < dims.length - 1; i++) {
      const dIn = dims[i] ?? inputDim;
      const dOut = dims[i + 1] ?? outputDim;
      const isOut = i === dims.length - 2;
      this.layers.push(new PPODenseLayer(dIn, dOut, isOut));
    }
  }

  public forward(state: number[]): number[] {
    return this.forwardWithCache(state).output;
  }

  public forwardWithCache(state: number[]): { output: number[]; caches: LayerForwardCache[] } {
    let cur = state;
    const caches: LayerForwardCache[] = [];
    for (const layer of this.layers) {
      const res = layer.forward(cur);
      cur = res.output;
      caches.push(res.cache);
    }
    return { output: cur, caches };
  }

  public zeroGrad(): void {
    for (const layer of this.layers) {
      layer.zeroGrad();
    }
  }

  public accumulateBackward(gradOutput: number[], caches: LayerForwardCache[]): void {
    let grad = gradOutput;
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      const cache = caches[i];
      if (layer && cache) {
        grad = layer.accumulateBackward(grad, cache);
      }
    }
  }

  public step(lr: number, batchSize: number, maxGradNorm: number): void {
    const safeBatch = Math.max(1, batchSize);
    let totalSqNorm = 0;
    for (const layer of this.layers) {
      totalSqNorm += layer.getGradSquaredNorm(safeBatch);
    }
    const globalNorm = Math.sqrt(totalSqNorm);
    const clipScale =
      maxGradNorm > 0 && globalNorm > maxGradNorm
        ? maxGradNorm / (globalNorm + 1e-8)
        : 1.0;

    const gradScale = clipScale / safeBatch;
    for (const layer of this.layers) {
      layer.applyAdamStep(lr, gradScale);
      layer.zeroGrad();
    }
  }

  public getWeights(): LayerWeights[] {
    return this.layers.map((l) => l.getWeights());
  }

  public setWeights(weights: LayerWeights[]): void {
    if (weights.length !== this.layers.length) {
      throw new Error(
        `Số tầng trọng số (${weights.length}) không khớp với mạng PPO (${this.layers.length})`
      );
    }
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      const w = weights[i];
      if (layer && w) {
        layer.setWeights(w);
      }
    }
  }
}
