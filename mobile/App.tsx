import { Feather } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackNavigationProp } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { BrandSplash } from "./src/components/BrandSplash";
import { ConnectionProvider, useConnection } from "./src/lib/connection";
import { ProjectsProvider } from "./src/lib/projects";
import { QueueProvider, useQueue } from "./src/lib/queue";
import { elevation, isDarkScheme, useColors } from "./src/lib/theme";
import type { RootStackParamList, TabParamList } from "./src/navigation";
import { LockGate } from "./src/components/LockGate";
import { ToastProvider } from "./src/components/Toast";
import { AddIncomeScreen } from "./src/screens/AddIncomeScreen";
import { CameraScreen } from "./src/screens/CameraScreen";
import { ConnectionScreen } from "./src/screens/ConnectionScreen";
import { HistoryScreen } from "./src/screens/HistoryScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { PreviewScreen } from "./src/screens/PreviewScreen";
import { ProcessingStatusScreen } from "./src/screens/ProcessingStatusScreen";
import { QRScannerScreen } from "./src/screens/QRScannerScreen";
import { QuickExpenseScreen } from "./src/screens/QuickExpenseScreen";
import { ProjectFormScreen } from "./src/screens/ProjectFormScreen";
import { ProjectScreen } from "./src/screens/ProjectScreen";
import { ProjectsScreen } from "./src/screens/ProjectsScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { BudgetsScreen } from "./src/screens/BudgetsScreen";
import { CategoriesScreen } from "./src/screens/CategoriesScreen";
import { ReportsScreen } from "./src/screens/ReportsScreen";
import { TransactionsScreen } from "./src/screens/TransactionsScreen";
import { UploadQueueScreen } from "./src/screens/UploadQueueScreen";

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

function Tabs() {
  const c = useColors();
  const { items } = useQueue();
  const open = items.filter((i) => i.state === "pending_sync" || i.state === "failed" || i.state === "uploading").length;
  const icon = { Home: "home", Transactions: "list", Budgets: "target", Reports: "pie-chart", Settings: "user" } as const;
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        animation: "shift",
        headerStyle: { backgroundColor: c.surface },
        headerTitleStyle: { color: c.text, fontWeight: "700", fontSize: 20 },
        headerShadowVisible: false,
        tabBarActiveTintColor: c.brand,
        tabBarInactiveTintColor: c.textMuted,
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: "600", marginTop: 2 },
        tabBarItemStyle: { paddingHorizontal: 0 },
        tabBarStyle: { backgroundColor: c.card, borderTopWidth: 0, height: 74, paddingTop: 8, paddingBottom: 12, ...elevation(c, 3) },
        tabBarIcon: ({ color, focused }) => (
          <View style={{ width: 54, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: focused ? c.brandSoft : "transparent" }}>
            <Feather name={icon[route.name]} size={20} color={color} />
          </View>
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ headerShown: false, tabBarBadge: open || undefined, tabBarBadgeStyle: { fontSize: 10, backgroundColor: c.coral } }} />
      <Tab.Screen
        name="Transactions"
        component={TransactionsScreen}
        options={({ navigation }) => ({
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={open ? `Upload queue, ${open} waiting` : "Upload queue"}
              hitSlop={10}
              style={{ marginRight: 16, flexDirection: "row", alignItems: "center", gap: 4 }}
              onPress={() => navigation.getParent<NativeStackNavigationProp<RootStackParamList>>()?.navigate("Queue")}
            >
              <Feather name="upload-cloud" size={20} color={c.brand} />
              {open > 0 && <Text style={{ color: c.brand, fontWeight: "700" }}>{open}</Text>}
            </Pressable>
          ),
        })}
      />
      <Tab.Screen name="Budgets" component={BudgetsScreen} />
      <Tab.Screen name="Reports" component={ReportsScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: "Profile", tabBarLabel: "Profile" }} />
    </Tab.Navigator>
  );
}

function Root() {
  const c = useColors();
  const { phase } = useConnection();
  if (phase === "loading") {
    return <View style={{ flex: 1, backgroundColor: c.surface }} />; // covered by the splash
  }
  const paired = phase !== "unpaired" && phase !== "revoked";
  const base: Theme = isDarkScheme(c) ? DarkTheme : DefaultTheme;
  const navTheme: Theme = { ...base, colors: { ...base.colors, primary: c.brand, background: c.surface, card: c.surface, text: c.text, border: c.border } };

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        initialRouteName={paired ? "Tabs" : "Connection"}
        screenOptions={{ headerStyle: { backgroundColor: c.surface }, headerTintColor: c.brand, headerTitleStyle: { color: c.text, fontWeight: "700" }, headerShadowVisible: false, animation: "slide_from_right" }}
      >
        <Stack.Screen name="Connection" component={ConnectionScreen} options={{ title: "Connection" }} />
        <Stack.Screen name="QRScanner" component={QRScannerScreen} options={{ title: "Scan pairing code", headerTransparent: true, headerTintColor: "#fff", headerTitleStyle: { color: "#fff" } }} />
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="Camera" component={CameraScreen} options={{ title: "", headerTransparent: true, headerTintColor: "#fff" }} />
        <Stack.Screen name="Preview" component={PreviewScreen} options={{ title: "Crop and send" }} />
        <Stack.Screen name="ProcessingStatus" component={ProcessingStatusScreen} options={{ title: "Status" }} />
        <Stack.Screen name="QuickExpense" component={QuickExpenseScreen} options={{ title: "Add expense", presentation: "modal" }} />
        <Stack.Screen name="AddIncome" component={AddIncomeScreen} options={{ title: "Add income", presentation: "modal" }} />
        <Stack.Screen name="Queue" component={UploadQueueScreen} options={{ title: "Upload queue" }} />
        <Stack.Screen name="Project" component={ProjectScreen} options={{ title: "Project" }} />
        <Stack.Screen name="Projects" component={ProjectsScreen} options={{ title: "Projects" }} />
        <Stack.Screen name="Categories" component={CategoriesScreen} options={{ title: "Categories" }} />
        <Stack.Screen name="PhoneHistory" component={HistoryScreen} options={{ title: "Sent from this phone" }} />
        <Stack.Screen name="ProjectForm" component={ProjectFormScreen} options={({ route }) => ({ title: route.params.clientId ? "Edit project" : "New project", presentation: "modal" })} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/** The app with the brand splash on top until saved pairing and queue state have loaded. */
function WithSplash() {
  const { phase } = useConnection();
  const [splashDone, setSplashDone] = useState(false);
  const onDone = useCallback(() => setSplashDone(true), []);
  return (
    <View style={{ flex: 1 }}>
      <LockGate>
        <Root />
      </LockGate>
      {!splashDone && <BrandSplash ready={phase !== "loading"} onDone={onDone} />}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ConnectionProvider>
        <QueueProvider>
          <ProjectsProvider>
            <ToastProvider>
              <StatusBar style="auto" />
              <WithSplash />
            </ToastProvider>
          </ProjectsProvider>
        </QueueProvider>
      </ConnectionProvider>
    </SafeAreaProvider>
  );
}
