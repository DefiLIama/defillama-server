import fetch from "node-fetch";
import { Write } from "../utils/dbInterfaces";
import { addToDBWritesList, getTokenAndRedirectData } from "../utils/database";

const chain = "anubi";
const rpc = process.env.ANUBIS_RPC || "https://rpc.anubispace.org";

const selectors = {
  token0: "0x0dfe1681",
  token1: "0xd21220a7",
  getReserves: "0x0902f1ac",
};

const quotes: {
  [address: string]: {
    symbol: string;
    decimals: number;
    fallbackPrice: number;
  };
} = {
  "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": {
    symbol: "DAI",
    decimals: 18,
    fallbackPrice: 1,
  },
  "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": {
    symbol: "USDT",
    decimals: 6,
    fallbackPrice: 1,
  },
};

const tokens = [
  {
    symbol: "gLGNS",
    token: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c",
    decimals: 18,
    pair: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d",
    quote: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",
    confidence: 0.55,
  },
  {
    symbol: "LGNS",
    token: "0x4d1d808a081fdac440703b3765fc61f8028c06b8",
    decimals: 9,
    pair: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0",
    quote: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",
    confidence: 0.65,
  },
  {
    symbol: "VST",
    token: "0x2241691acf995f0fd64a014ca0abf6027c116992",
    decimals: 18,
    pair: "0xf4ffaecbe3c436c9bf2f28b6cfbbbbacc9dbef42",
    quote: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e",
    confidence: 0.55,
  },
  {
    symbol: "AOS",
    token: "0x495a9175e3c3dda113fe6a68aa6fcf7cd0bc402f",
    decimals: 18,
    pair: "0x1dea203ab149fc15e3b340264a106a2544f7de00",
    quote: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e",
    confidence: 0.55,
  },
  {
    symbol: "GD",
    token: "0x21b6b0b3fab224921d3054d187e324a673411b4c",
    decimals: 18,
    pair: "0x5c4e917a8877a752bdf54b81a6cbd2c6e61da2aa",
    quote: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e",
    confidence: 0.55,
  },
  {
    symbol: "RM",
    token: "0x2e045e1380f5f5b6e7550328910a7377c9fce59d",
    decimals: 9,
    pair: "0x8cbabf4e076baaad295fd32b3249e7f9d812b9c5",
    quote: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e",
    confidence: 0.6,
  },
  {
    symbol: "AUG",
    token: "0x5df8fd82020d7e128f4006bf91465987b1dea57f",
    decimals: 18,
    pair: "0x1c208b7b3b9cc435b490ca07c51a80e10dbb68a5",
    quote: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e",
    confidence: 0.55,
  },
];

type PairData = {
  token0: string;
  token1: string;
  reserve0: number;
  reserve1: number;
};

async function rpcBatch(calls: { to: string; data: string }[]) {
  const response = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(
      calls.map((call, id) => ({
        jsonrpc: "2.0",
        id,
        method: "eth_call",
        params: [{ to: call.to, data: call.data }, "latest"],
      }))
    ),
  }).then((res) => res.json());

  return response
    .sort((a: any, b: any) => a.id - b.id)
    .map((res: any) => res.result);
}

function parseAddress(hex: string) {
  return `0x${hex.slice(-40).toLowerCase()}`;
}

function parseUint(hex: string, index: number) {
  return Number(`0x${hex.slice(2 + index * 64, 2 + (index + 1) * 64)}`);
}

async function getPairData(pair: string): Promise<PairData> {
  const [token0Raw, token1Raw, reservesRaw] = await rpcBatch([
    { to: pair, data: selectors.token0 },
    { to: pair, data: selectors.token1 },
    { to: pair, data: selectors.getReserves },
  ]);

  return {
    token0: parseAddress(token0Raw),
    token1: parseAddress(token1Raw),
    reserve0: parseUint(reservesRaw, 0),
    reserve1: parseUint(reservesRaw, 1),
  };
}

export default async function anubis(timestamp: number = 0) {
  console.log("starting anubis");

  const THIRTY_MINUTES = 1800;
  if (+timestamp !== 0 && timestamp < +new Date() / 1e3 - THIRTY_MINUTES)
    throw new Error("Can't fetch historical data");

  const writes: Write[] = [];
  const quoteTokens = Array.from(new Set(tokens.map((token) => token.quote)));
  const quotePrices = await getTokenAndRedirectData(
    quoteTokens,
    chain,
    timestamp
  );
  const priceLog: any[] = [];

  for (const token of tokens) {
    const quote = quotes[token.quote];
    const quoteData = quotePrices.find(
      (price) => price.address.toLowerCase() === token.quote
    );
    const quotePrice = quoteData?.price ?? quote.fallbackPrice;
    const confidence = quoteData?.price
      ? token.confidence
      : token.confidence * 0.8;
    const pairData = await getPairData(token.pair);
    const tokenIsToken0 = pairData.token0 === token.token;
    const quoteIsToken0 = pairData.token0 === token.quote;

    if (!tokenIsToken0 && pairData.token1 !== token.token) continue;
    if (!quoteIsToken0 && pairData.token1 !== token.quote) continue;

    const tokenReserve =
      (tokenIsToken0 ? pairData.reserve0 : pairData.reserve1) /
      10 ** token.decimals;
    const quoteReserve =
      (quoteIsToken0 ? pairData.reserve0 : pairData.reserve1) /
      10 ** quote.decimals;
    const quoteReserveUsd = quoteReserve * quotePrice;
    if (tokenReserve <= 0 || quoteReserveUsd < 10_000) continue;

    const price = quoteReserveUsd / tokenReserve;
    addToDBWritesList(
      writes,
      chain,
      token.token,
      price,
      token.decimals,
      token.symbol,
      timestamp,
      "anubis",
      confidence
    );

    priceLog.push({
      symbol: token.symbol,
      price,
      pair: token.pair,
      quote: quote.symbol,
      tokenReserve,
      quoteReserve,
      quotePrice,
      quoteReserveUsd,
      confidence,
    });
  }

  console.table(priceLog);
  return writes;
}
