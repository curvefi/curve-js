import {expect} from "chai";
import {formatUnits} from "ethers";
import type {Curve} from "../src/curve.js";
import {ETH_ADDRESS, getCoinsData} from "../src/utils.js";

const USDC = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
const WBTC = "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599";

const TOKENS: Record<string, Record<string, unknown>> = {
    [USDC]: { name: "USD Coin", symbol: "USDC", decimals: BigInt(6) },
    [WBTC]: { name: "Wrapped BTC", symbol: "WBTC", decimals: BigInt(8) },
};

const ethData = { name: "Ethereum", symbol: "ETH", decimals: 18 };
const usdcData = { name: "USD Coin", symbol: "USDC", decimals: 6 };
const wbtcData = { name: "Wrapped BTC", symbol: "WBTC", decimals: 8 };

// Answers the multicall from TOKENS, so this test needs no RPC
const curve = {
    constants: { COINS: {} },
    getEthIndex: (addresses: string[]) => addresses.indexOf(ETH_ADDRESS),
    formatUnits,
    multicallProvider: {
        all: async (calls: { contract: { address: string }, name: string }[]) =>
            calls.map(({ contract, name }) => TOKENS[contract.address][name]),
    },
} as unknown as Curve;

describe("getCoinsData", function () {
    it("returns the data of tokens", async function () {
        expect(await getCoinsData.call(curve, USDC, WBTC)).to.deep.equal([usdcData, wbtcData]);
    });

    it("returns the data of ETH in first position", async function () {
        expect(await getCoinsData.call(curve, ETH_ADDRESS, USDC, WBTC)).to.deep.equal([ethData, usdcData, wbtcData]);
    });

    it("returns the data of ETH in second position", async function () {
        expect(await getCoinsData.call(curve, USDC, ETH_ADDRESS, WBTC)).to.deep.equal([usdcData, ethData, wbtcData]);
    });

    it("returns the data of ETH in last position", async function () {
        expect(await getCoinsData.call(curve, [USDC, WBTC, ETH_ADDRESS])).to.deep.equal([usdcData, wbtcData, ethData]);
    });
});
