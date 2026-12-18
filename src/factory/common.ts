import { ICurve, IPoolDataShort } from "../interfaces";
import { getPoolIdBySwapAddress } from "../utils.js";
import {type Curve} from "../curve.js";

export function setFactoryZapContracts(this: ICurve, isCrypto: boolean): void {
    const basePoolIdZapDict = (isCrypto ? this.constants.CRYPTO_FACTORY_CONSTANTS : this.constants.STABLE_FACTORY_CONSTANTS).basePoolIdZapDict ?? {};
    for (const basePoolId in basePoolIdZapDict) {
        if (!Object.prototype.hasOwnProperty.call(basePoolIdZapDict, basePoolId)) continue;
        const basePool = basePoolIdZapDict[basePoolId];

        if(basePool.address in this.constants) continue;

        this.setContract(basePool.address, basePool.ABI);
    }
}

export function getPoolIdByAddress(this: Curve, poolList: IPoolDataShort[] , address: string): string {
    const pool = poolList.find((item) => item.address.toLowerCase() === address.toLowerCase())
    if(pool) {
        return pool.id;
    } else {
        return getPoolIdBySwapAddress.call(this, address.toLowerCase())
    }
}

export async function getLastFactoryPoolIndex(this: Curve, factoryAddress: string): Promise<number> {
    const factoryContract = this.contracts[factoryAddress].contract;
    const poolCount = Number(this.formatUnits(await factoryContract.pool_count(this.constantOptions), 0));
    return poolCount === 0 ? 0 : poolCount - 1;
}

// Temporary while factories migrate index 0 at different times. Once all use the new
// blueprint, remove this helper and keep only the DEFAULT index check in deploy.ts.
export async function hasTwoCryptoV31Blueprint(this: Curve): Promise<boolean> {
    const factory = this.contracts[this.constants.ALIASES.twocrypto_factory].contract;
    const blueprint = await factory.pool_implementations(0, this.constantOptions);
    return blueprint.toLowerCase() === "0xc3004a797bc575c996119877aab4e53592800a60";
}
