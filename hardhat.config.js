import { defineConfig } from "hardhat/config";
import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatEthersChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import hardhatMocha from "@nomicfoundation/hardhat-mocha";

export default defineConfig({
  plugins: [hardhatEthers, hardhatEthersChaiMatchers, hardhatMocha],
  solidity: {
    version: "0.8.28",
    settings: {
      // Our networks stop at London and do not know PUSH0, which newer targets use.
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    // Tests run on a simulated network with the same rules as our own networks, so
    // that an unsupported instruction fails here rather than at deployment.
    default: { type: "edr-simulated", chainType: "l1", hardfork: "london" },
  },
});
