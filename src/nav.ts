import type { CompositeScreenProps } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { Job } from './api/types';

export type RootStackParamList = {
  Tabs: undefined;
  JobDetail: { jobId: number; job?: Job };
  Libraries: undefined;
  Library: { libraryId: number; name: string };
  Schedule: undefined;
};

export type TabParamList = {
  Status: undefined;
  Jobs: undefined;
  Approve: undefined;
  Workers: undefined;
  Settings: undefined;
};

export type StatusScreenProps = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, 'Status'>,
  NativeStackScreenProps<RootStackParamList>
>;

export type JobsScreenProps = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, 'Jobs'>,
  NativeStackScreenProps<RootStackParamList>
>;
