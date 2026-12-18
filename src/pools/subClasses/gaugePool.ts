import {Contract} from "ethers";
import {IDict} from '../../interfaces.js';
import {type Curve} from "../../curve.js";
import {
    DIGas,
    ensureAllowance,
    ensureAllowanceEstimateGas,
    getCoinsData,
    hasAllowance,
    mulBy1_3,
    parseUnits,
    smartNumber,
} from "../../utils.js";

const DEPOSIT_REWARD_TOKEN_ABI_2 = [{
    stateMutability: "nonpayable", type: "function", name: "deposit_reward_token",
    inputs: [{ name: "_reward_token", type: "address" }, { name: "_amount", type: "uint256" }], outputs: [],
}];
const DEPOSIT_REWARD_TOKEN_ABI_3 = [{
    stateMutability: "nonpayable", type: "function", name: "deposit_reward_token",
    inputs: [{ name: "_reward_token", type: "address" }, { name: "_amount", type: "uint256" }, { name: "_epoch", type: "uint256" }], outputs: [],
}];

const ADD_REWARD_MIN_VERSION_L1: [number, number, number] = [6, 1, 0];
const ADD_REWARD_MIN_VERSION_L2: [number, number, number] = [0, 2, 0];
const REWARD_EPOCH_MIN_VERSION_L1: [number, number, number] = [6, 1, 0];
const REWARD_EPOCH_MIN_VERSION_L2: [number, number, number] = [1, 0, 0];

const _parseVersion = (version: string): [number, number, number] => {
    const parts = version.trim().replace(/^v/i, "").split(".").map((x) => parseInt(x, 10));
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
};

const _gte = (a: [number, number, number], b: [number, number, number]): boolean => {
    for (let i = 0; i < 3; i++) {
        if (a[i] > b[i]) return true;
        if (a[i] < b[i]) return false;
    }
    return true;
};

export interface IGaugePool {
    address: string;
    poolName: string;
    gaugeManager(): Promise<string>;
    gaugeDistributors(): Promise<IDict<string>>;
    gaugeVersion(): Promise<string | null>;
    /* DEPOSIT REWARD */
    addReward(rewardToken: string, distributor: string): Promise<string>,
    isDepositRewardAvailable(): Promise<boolean>;
    depositRewardPeriodSupported(): Promise<boolean>;
    depositRewardIsApproved(rewardToken: string, amount: number | string): Promise<boolean>
    depositReward(rewardToken: string, amount: string | number, epoch: string | number): Promise<string>
    depositRewardApprove(rewardToken: string, amount: number | string): Promise<string[]>

    estimateGas: {
        addReward(rewardToken: string, distributor: string): Promise<number | number[]>,
        depositReward(rewardToken: string, amount: string | number, epoch: string | number): Promise<number | number[]>,
        depositRewardApprove(rewardToken: string, amount: number | string): Promise<number | number[]>,
    };
}

export class GaugePool implements IGaugePool {
    estimateGas;

    constructor(readonly address: string, readonly poolName: string, readonly curve: Curve) {
        this.address = address;
        this.poolName = poolName;
        this.estimateGas = {
            addReward: this.addRewardEstimateGas.bind(this),
            depositRewardApprove: this.depositRewardApproveEstimateGas.bind(this),
            depositReward: this.depositRewardEstimateGas.bind(this),
        }
    }


    public async gaugeManager(): Promise<string> {
        const curve = this.curve
        if(!this.address || this.address === curve.constants.ZERO_ADDRESS) {
            return curve.constants.ZERO_ADDRESS;
        } else {
            try {
                return await curve.contracts[this.address].contract.manager();
            } catch {
                return curve.constants.ZERO_ADDRESS;
            }
        }
    }

    public async gaugeDistributors(): Promise<IDict<string>> {
        const { contract: gaugeContract, multicallContract: gaugeMulticallContract } = this.curve.contracts[this.address];

        const rewardCount = Number(this.curve.formatUnits(await gaugeContract.reward_count(this.curve.constantOptions), 0));

        let calls = [];
        for (let i = 0; i < rewardCount; i++) {
            calls.push(gaugeMulticallContract.reward_tokens(i));
        }

        const rewardTokens = await this.curve.multicallProvider.all(calls) as string[]

        calls = [];

        for (let i = 0; i < rewardCount; i++) {
            calls.push(gaugeMulticallContract.reward_data(rewardTokens[i]));
        }

        const rewardData: Array<{distributor: string}> = await this.curve.multicallProvider.all(calls)

        const gaugeDistributors: IDict<string> = {};
        for (let i = 0; i < rewardCount; i++) {
            gaugeDistributors[rewardTokens[i]] = <string>rewardData[i].distributor;
        }

        return gaugeDistributors;
    }

    public async gaugeVersion(): Promise<string | null> {
        const curve = this.curve
        if(!this.address || this.address === curve.constants.ZERO_ADDRESS) {
            return null;
        } else {
            try {
                return await curve.contracts[this.address].contract.version();
            } catch {
                return null;
            }
        }
    }

    private async _addReward(_reward_token: string, _distributor: string, estimateGas = false): Promise<string | number | number[]> {
        const curve = this.curve
        if(this.address !== curve.constants.ZERO_ADDRESS && this.address) {
            const gas = await curve.contracts[this.address].contract.add_reward.estimateGas(_reward_token, _distributor, { ...curve.constantOptions });
            if (estimateGas) return smartNumber(gas);

            const gasLimit = mulBy1_3(DIGas(gas));

            return (await curve.contracts[this.address].contract.add_reward(_reward_token, _distributor, { ...curve.options, gasLimit })).hash;
        }

        throw Error(`Pool ${this.poolName} does not have gauge`)
    }

    private async addRewardEstimateGas(rewardToken: string, distributor: string): Promise<number | number[]> {
        return await this._addReward(rewardToken, distributor, true) as number | number[];
    }

    public async addReward(rewardToken: string, distributor: string): Promise<string> {
        return await this._addReward(rewardToken, distributor) as string;
    }

    public async isDepositRewardAvailable(): Promise<boolean> {
        const version = await this.gaugeVersion();
        if (!version) return false;
        const threshold = this.curve.chainId === 1 ? ADD_REWARD_MIN_VERSION_L1 : ADD_REWARD_MIN_VERSION_L2;
        return _gte(_parseVersion(version), threshold);
    }

    public async depositRewardPeriodSupported(): Promise<boolean> {
        const version = await this.gaugeVersion();
        if (!version) return false;
        const threshold = this.curve.chainId === 1 ? REWARD_EPOCH_MIN_VERSION_L1 : REWARD_EPOCH_MIN_VERSION_L2;
        return _gte(_parseVersion(version), threshold);
    }

    public async depositRewardIsApproved(rewardToken: string, amount: number | string): Promise<boolean> {
        return await hasAllowance.call(this.curve, [rewardToken], [amount], this.curve.signerAddress, this.address);
    }

    private async depositRewardApproveEstimateGas(rewardToken: string, amount: number | string): Promise<number | number[]> {
        return await ensureAllowanceEstimateGas.call(this.curve, [rewardToken], [amount], this.address);
    }

    public async depositRewardApprove(rewardToken: string, amount: number | string): Promise<string[]> {
        return await ensureAllowance.call(this.curve, [rewardToken], [amount], this.address);
    }

    private async _depositReward(rewardToken: string, amount: string | number, epoch: string | number, estimateGas = false): Promise<string | number | number[]> {
        const curve = this.curve;
        if (!estimateGas) await ensureAllowance.call(curve, [rewardToken], [amount], this.address);

        const periodSupported = await this.depositRewardPeriodSupported();
        const abi = periodSupported ? DEPOSIT_REWARD_TOKEN_ABI_3 : DEPOSIT_REWARD_TOKEN_ABI_2;
        const contract = new Contract(this.address, abi, curve.signer || curve.provider);

        const decimals = (await getCoinsData.call(curve, rewardToken))[0].decimals;

        const _amount = parseUnits(amount, decimals);
        const args = periodSupported ? [rewardToken, _amount, epoch] : [rewardToken, _amount];

        const gas = await contract.deposit_reward_token.estimateGas(...args, { ...curve.constantOptions });
        if (estimateGas) return smartNumber(gas);

        const gasLimit = mulBy1_3(DIGas(gas));
        return (await contract.deposit_reward_token(...args, { ...curve.options, gasLimit})).hash;
    }

    async depositRewardEstimateGas(rewardToken: string, amount: string | number, epoch: string | number): Promise<number | number[]> {
        return await this._depositReward(rewardToken, amount, epoch, true) as number | number[]
    }

    public async depositReward(rewardToken: string, amount: string | number, epoch: string | number): Promise<string> {
        return await this._depositReward(rewardToken, amount, epoch) as string
    }
}

