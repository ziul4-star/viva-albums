export const APP_NAME = 'Viva Albums';
export const APP_VERSION = '1.5.0';
export const GITHUB_REPO = 'ziul4-star/viva-albums';
export const GITHUB_URL = 'https://github.com/ziul4-star/viva-albums';
export const GITHUB_ISSUES_URL = `${GITHUB_URL}/issues`;
export const GITHUB_RELEASES_URL = `${GITHUB_URL}/releases`;
export const LICENSE_NAME = 'MIT';
export const DONATION_PIX_KEY = '6535f92e-372d-4cd6-a918-a5fe6339dee7';
export const DONATION_BTC_NATIVE_ADDRESS = 'bc1q42lcehfahap9q9eaf7z38ecq27tjmufx93ptyk';
export const DONATION_LTC_NATIVE_ADDRESS = 'ltc1qy6xndqvxy4ejkjpvjdw4vm52gz30hgssxum0kf';
export const DONATION_BNB_BSC_ADDRESS = '0x5b6D907E6362aEcEC488434A0D916016681eEfD8';
export const DONATION_BTC_BSC_ADDRESS = '0xcfaf5c44090bd64f49eba11b94b0b18538cc9897';
export const DONATION_BTC_NETWORK = 'BSC (BNB Smart Chain / BEP-20)';

export type DonationNetworkKind = 'native' | 'bsc';

export interface DonationWallet {
  id: string;
  coin: string;
  title: string;
  network: string;
  networkKind: DonationNetworkKind;
  subtitle: string;
  address: string;
}

export const DONATION_WALLETS: readonly DonationWallet[] = [
  {
    id: 'btc-native',
    coin: 'BTC',
    title: 'BTC Rede Nativa',
    network: 'Bitcoin Mainnet (Bech32)',
    networkKind: 'native',
    subtitle: 'Rede nativa Bitcoin (SegWit / Bech32)',
    address: DONATION_BTC_NATIVE_ADDRESS,
  },
  {
    id: 'ltc-native',
    coin: 'LTC',
    title: 'LTC Rede Nativa',
    network: 'Litecoin Mainnet (Bech32)',
    networkKind: 'native',
    subtitle: 'Rede nativa Litecoin (Bech32)',
    address: DONATION_LTC_NATIVE_ADDRESS,
  },
  {
    id: 'bnb-bsc',
    coin: 'BNB',
    title: 'BNB Rede BSC',
    network: 'BNB Smart Chain (BEP-20)',
    networkKind: 'bsc',
    subtitle: 'BNB na rede BSC (BNB Smart Chain / BEP-20)',
    address: DONATION_BNB_BSC_ADDRESS,
  },
  {
    id: 'btc-bsc',
    coin: 'BTC / BTCB',
    title: 'Bitcoin/BTCB Rede BSC',
    network: DONATION_BTC_NETWORK,
    networkKind: 'bsc',
    subtitle: 'Carteira compatível com token BTCB / BEP-20',
    address: DONATION_BTC_BSC_ADDRESS,
  },
] as const;
