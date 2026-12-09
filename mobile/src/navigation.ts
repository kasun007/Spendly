import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { CompositeScreenProps, NavigatorScreenParams } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

export type TabParamList = {
  Home: undefined;
  Spending: undefined;
  Projects: undefined;
  History: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  Connection: undefined;
  QRScanner: undefined;
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  Camera: undefined;
  Preview: { uri: string; width: number; height: number };
  ProcessingStatus: { uploadId?: string; receiptId?: string };
  /** With a projectId the expense is added to that project (kept on the phone until pushed). */
  /** projectId: add to that project (kept on the phone until pushed). editId: change a queued expense or an unsent project expense. */
  QuickExpense: { projectId?: string; editId?: string } | undefined;
  AddIncome: { editId?: string } | undefined;
  Queue: undefined;
  Project: { clientId: string };
  ProjectForm: { clientId?: string };
};

export type RootScreen<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;
export type TabScreen<K extends keyof TabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, K>,
  NativeStackScreenProps<RootStackParamList>
>;
