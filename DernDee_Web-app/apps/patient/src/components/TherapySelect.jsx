import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Dumbbell, Timer } from 'lucide-react';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';
import { useSensorSummary } from '@shared/hooks/useSensorSummary.js';
import { hasConnectedShankSensor } from '@shared/gait/gaitSensorSelection.js';
import { SENSOR_PLACEMENT_GUIDES } from '@shared/sensors/sensorPlacementGuides.js';
import SensorPlacementSheet from './SensorPlacementSheet.jsx';

const TherapySelect = () => {
    const navigate = useNavigate();
    const freeWalkReady = useSensorSummary(hasConnectedShankSensor);
    const [guide, setGuide] = useState(null);

    const modes = [
        {
            id: 'exercise',
            title: 'StepD Muscle Games',
            description: '9 physio exercises with guided targets.',
            icon: Dumbbell,
            iconBg: 'bg-teal-100',
            iconColor: 'text-teal-700',
            route: '/exercise',
            // the games pair sensors themselves and offer a demo mode without them
            ready: true,
            guide: null,
        },
        {
            id: 'freewalk',
            title: 'Free Walk',
            description: 'General walking exercise with AI.',
            icon: Timer,
            iconBg: 'bg-green-100',
            iconColor: 'text-green-600',
            route: '/walk-session',
            ready: freeWalkReady,
            guide: SENSOR_PLACEMENT_GUIDES.freeWalk,
        },
    ];

    const open = (mode) => {
        if (mode.ready) navigate(mode.route);
        else setGuide(mode.guide);
    };

    return (
        <div className="min-h-screen bg-gradient-to-b from-blue-50 via-blue-100 to-blue-200 font-sans">
            <header className="bg-white shadow-xl px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between">
                <button
                    onClick={() => navigate('/home')}
                    className="flex items-center gap-2 text-gray-600 hover:text-gray-800 transition-colors"
                    aria-label="Back"
                >
                    <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
                <img src={stepdeeLogo} alt="StepDee" className="h-8 sm:h-10 md:h-12 object-contain" />
                <div className="w-8" />
            </header>

            <main className="p-6 sm:p-8 md:p-12 max-w-7xl mx-auto flex flex-col items-center justify-center min-h-[calc(100vh-80px)]">
                <div className="text-center mb-8 sm:mb-12 space-y-2">
                    <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black text-gray-800 tracking-tight leading-tight">
                        Choose Therapy Mode
                    </h1>
                    <p className="text-base sm:text-lg md:text-xl text-gray-500 font-medium tracking-wide">
                        Select your training program today
                    </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 md:gap-8 w-full max-w-4xl">
                    {modes.map((mode) => {
                        const Icon = mode.icon;
                        return (
                            <button
                                type="button"
                                key={mode.id}
                                onClick={() => open(mode)}
                                className="group bg-white rounded-[2rem] border-4 border-transparent shadow-xl hover:shadow-2xl hover:border-blue-200 p-5 sm:p-6 flex flex-col items-center justify-center text-center min-h-[180px] sm:min-h-[220px] transition-all duration-300 hover:scale-[1.02]"
                            >
                                <div className={`w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 ${mode.iconBg} rounded-full flex items-center justify-center mb-4 shadow-md group-hover:scale-110 transition-transform duration-300`}>
                                    <Icon className={`w-7 h-7 sm:w-8 sm:h-8 md:w-10 md:h-10 ${mode.iconColor}`} />
                                </div>
                                <h2 className="text-xl sm:text-2xl font-black mb-2 tracking-tight text-gray-800">{mode.title}</h2>
                                <p className="text-sm sm:text-base font-medium leading-relaxed text-gray-500">{mode.description}</p>
                            </button>
                        );
                    })}
                </div>
            </main>

            <SensorPlacementSheet
                open={Boolean(guide)}
                title={guide?.title}
                note={guide?.note}
                images={guide?.images}
                onConnect={() => navigate('/device-connection', { state: { returnTo: '/therapy' } })}
                onClose={() => setGuide(null)}
            />
        </div>
    );
};

export default TherapySelect;
