import React from 'react';
import { Outlet } from 'react-router-dom';
import Navigation from './Navigation';
import { useCloudSetup } from '@/api/cloudSetup';
import { cloudViewerBase, isElectron } from '@/utils/platform';

const MainLayout: React.FC = () => {
  const cloud = useCloudSetup(!isElectron() && !cloudViewerBase());
  return (
    <div className="flex min-h-dvh w-full flex-col bg-surface-base text-text-primary">
      <Navigation cloud={cloud} />
      <Outlet context={cloud} />
    </div>
  );
};

export default MainLayout;
